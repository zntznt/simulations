// A draft holds both local selections. Keep the completed chart visible during
// a turn, but don't let a draft become a stop or survive a failed calculation.
class ComparisonView {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.timing = [];
    this.stops = [];
    this.keptGroups = new Map();
    this.choiceListeners = new WeakMap();
  }

  // A hold, a shared-rate sample, lined-up steps or a paused input are on the charts. None is the current pair.
  get previewing() { return !!(this.holding || this.shared?.shown || this.lineup || this.pause); }

  stopChoosing() {
    this.closePause();
    this.releaseHold();
    this.closeShared();
    this.closeLineup();
    this.candidate?.close();
    this.candidate = null;
    this.el('chooser-progress').hidden = true;
  }

  // Capture only what a single Compare control and listener can reproduce.
  // Undefined: nothing staged. Null: preserve the trial in Fieldwork only.
  fieldworkTrial(k, left) {
    const { control, listener } = left;
    if (k.routes?.length || (listener.measure || '') !== (k.measure || '') || k.sample != null || k.response?.peek != null || k.inspect || k.blending) return null;
    if (!k.tried.size) return;
    const turn = k.tried.get(this.app._knobRef(k));
    if (k.tried.size !== 1 || turn?.value !== k.value || !k.before || !k.after || k.played !== k.value ||
        control.id !== k.id || control.key !== k.key || control.value !== k.start ||
        listener.id !== k.watch || left.steps !== k.steps) return null;
    const data = this.app.diagram.toJSON();
    if (modelKey(data) + (data.seed || 'try') !== k.modelKey) return null;
    const baseline = traceSeries(k.before, k.watch, k.measure);
    const trial = traceSeries(k.after, k.watch, k.measure);
    if (!baseline || !trial) return null;
    return Object.freeze({ ...left, value: k.value, baseline: Object.freeze([...baseline]), trial: Object.freeze([...trial]) });
  }

  async choose(entry) {
    this.stopChoosing();
    this.el('chooser-error').hidden = true;
    let session;
    try {
      session = this.app._comparisonWith(entry, this.session);
    } catch (e) {
      this.status('Cannot compare this diagram: ' + e.message);
      return;
    }
    this.candidate = session;
    this.el('chooser-progress').hidden = false;
    const k = this.app._knob;
    const anchor = this.session?.current[0];
    const draft = [0, 1].map(side => {
      if (!side && anchor) return anchor;
      const { controls, listeners } = session.source(side);
      const control = (!side && controls.find(c => c.id === k.id && c.key === k.key)) || controls[0];
      const listener = (!side && listeners.find(n => n.id === k.watch && (n.measure || '') === (k.measure || ''))) ||
        listeners.find(n => n.id === control.id) || listeners[0];
      const steps = anchor?.steps ?? (k.steps || 50);
      return { control, listener, value: control.value, steps, at: Math.min(k.at ?? steps, steps) };
    });
    const offer = !anchor ? this.fieldworkTrial(k, draft[0]) : undefined;
    const held = k.routes?.length ? 'Patch in Fieldwork' :
      k.tried.size > 1 ? k.tried.size + ' edits not copied' : 'Trial stayed in Fieldwork';
    let pair;
    try {
      pair = await session.preview(...draft);
    } catch (e) {
      if (this.candidate !== session) return;
      this.stopChoosing();
      this.status('Cannot compare this diagram: ' + e.message);
      return;
    }
    if (!pair || session !== this.candidate) return;
    if (this.session) this.session.replace(session);
    else { this.session = session; this.offer = offer; this.held = held; }
    this.candidate = null;
    this.el('chooser-progress').hidden = true;
    this.restore(pair);
  }

  async preview(expected = null) {
    this.closePause();
    this.closeShared();
    this.closeLineup();
    const session = this.session, pass = this.pass = {};
    const pending = session.preview(...this.draft, expected);
    this.busy(true);
    try {
      const result = await pending;
      if (pass === this.pass && result) this.show(result);
    } catch (e) {
      if (pass !== this.pass) return;
      if (expected) this.offer = null;
      if (session.current) this.show(session.current);
      this.status('Cannot preview: ' + e.message);
    } finally {
      if (pass === this.pass) this.busy(false);
    }
  }

  async listenBoth(listener) {
    const { stop, side, follow } = this.overlay, session = this.session;
    if (listener === stop[side].listener) return this.backToReading();
    const pass = this.pass = {};
    const pending = session.followOverlay(stop, side, listener);
    this.busy(true);
    try {
      const result = await pending;
      if (!result || pass !== this.pass) return;
      this.overlay.follow = { ...result, back: follow?.back ?? result.back, reading: session.current[side],
        origin: follow ? follow.origin : this.overlay.origin };
      this.restore(session.current);
      this.app._announce(listener.label + ' · Both trials measured');
    } catch (e) {
      if (pass !== this.pass) return;
      this.restore(session.current);
      this.status('Cannot measure both trials: ' + e.message);
    }
  }

  backToReading() {
    const pair = this.overlay?.follow?.back();
    if (!pair) return;
    const side = this.el('sides').children[this.overlay.side];
    // A listener detour may itself have started from a chart jump.
    this.overlay.resumeAt = this.overlay.follow.origin;
    delete this.overlay.follow;
    this.restore(pair);
    side.querySelector('[data-pick=listener]').focus();
  }

  restore(pair, clearTiming = true) {
    this.closePause();
    this.closeShared();
    this.closeLineup();
    if (clearTiming) this.timing = [];
    this.drag = null;
    this.pass = null;
    if (this.visibleSource !== this.session.source(1)) this.start();
    // A recalled reading should be visible even if a picker covered its chart.
    for (const side of this.root.querySelectorAll('[data-picking]')) {
      delete side.dataset.picking;
      side.querySelector('[aria-expanded=true]').setAttribute('aria-expanded','false');
    }
    this.show(pair);
    this.busy(false);
  }

  cancel() {
    this.session.cancel();
    if (this.session.current) this.restore(this.session.current, false);
    else this.close();
  }

  close() {
    this.closePause();
    this.releaseHold();
    this.closeShared();
    this.closeLineup();
    this.pass = null;
    this.session?.close();
    this.session = null;
    this.offer = undefined;
    this.visibleSource = null;
    this.draft = null;
    this.stops = [];
    this.overlay = null;
    this.keptGroups.clear();
    this.el('pairs').replaceChildren();
    this.el('sides').replaceChildren();
    this.entries = null;
    this.el('entries').replaceChildren();
    this.el('library-find').oninput = null;
    this.hide();
  }

  el(key, root = this.root) { return root.querySelector('[data-dia="' + key + '"]'); }
  clone(name) { return document.getElementById('dia-' + name).content.firstElementChild.cloneNode(true); }

  // Equal values at a saved step need not mean equal histories. Derive the
  // cue from the frozen samples, never the diagram currently in the editor.
  static keptReading({control, listener, value, at, steps, baseline, trial, first}) {
    const read = a => at >= a.length ? 'Ended' : Number.isFinite(a[at]) ? fmtStat(a[at]) : 'Missing';
    const model = read(baseline), tried = read(trial);
    const last = Math.min(baseline.length,trial.length) - 1;
    // A sparse array skips holes in every(), so read each index explicitly.
    const incomplete = series => {
      for (const x of series) if (!Number.isFinite(x)) return true;
      return false;
    };
    const missing = incomplete(baseline) || incomplete(trial);
    const split = first != null;
    let cue = '';
    if (last < 0) cue = 'No samples';
    else if (at > last) cue = 'Through ' + last;
    else if (!Number.isFinite(baseline[at]) || !Number.isFinite(trial[at])) cue = 'Incomplete';
    else if (readsSame(baseline[at],trial[at]) || model === tried) {
      if (value === control.value) cue = 'Reset';
      else if (split) cue = 'Split ' + first;
      else if (missing) cue = 'Incomplete';
      else if (last < steps) cue = 'Partial to ' + last;
      else cue = 'Match to ' + last;
    }
    const history = value === control.value ? 'reset setting' : split ? 'first split at step ' + first :
      missing || last < 0 ? 'incomplete readings' : 'match through step ' + last;
    const extent = series => series.length ? 'through ' + (series.length - 1) : 'not recorded';
    const coverage = 'Model ' + extent(baseline) + ', Tried ' + extent(trial) + ' of ' + steps;
    const detail = control.owner + ' ' + control.label + ' ' + control.value + ' → ' + value + ' · ' +
      listener.label + ' at step ' + at + ': ' + model + ' → ' + tried + '; ' + history + '; ' + coverage;
    return { reading: model + '→' + tried + ' @' + at, cue, detail };
  }

  // At the same cursors, identify which setting produced each result,
  // even when the outcomes differ. Keep distinct history cues compact.
  distinguishStops(button, pair, name) {
    const spans = [...button.querySelectorAll('span')];
    const key = JSON.stringify([name, !!pair.link, ...pair.map(({at}, i) => {
      const cue = spans[i].nextElementSibling;
      return [at, cue?.matches('small') ? cue.textContent : null];
    })]);
    const group = this.keptGroups.get(key) || [];
    this.keptGroups.set(key, group);
    group.push(pair.map(({control, value, listener}, i) => ({
      span: spans[i], reading: spans[i].textContent,
      fields: [control.owner, control.label, control.value + '→' + value, listener.label]
    })));
    if (group.length === 1) return;
    group[0].forEach(({fields}, i) => {
      const differs = fields.map((field, j) => group.some(stop => stop[i].fields[j] !== field));
      if (differs[2]) differs[1] = true; // Label a setting change separately from the reading.
      for (const stop of group) {
        const side = stop[i];
        const prefix = side.fields.filter((_, j) => differs[j]);
        if (prefix.length) side.span.textContent = prefix.join(' ') + ' · ' + side.reading;
      }
    });
  }

  bind() {
    const get = key => this.el(key);
    const open = this.open = document.getElementById('dia-open');
    open.onclick = () => {
      if (!this.root.hidden && (!this.app._wide || this.app._tab === 'diagrams')) return this.hide();
      this.root.hidden = false;
      if (this.app._wide) this.app._dockTab('diagrams');
      open.setAttribute('aria-expanded', 'true');
      if (!this.session || this.root.dataset.view === 'choose') this.library();
      else this.title();
    };
    this.bindLink();
    this.bindShared();
    this.bindLineup();
    this.bindPause();
    get('library').onclick = () => {
      // The empty-state button disappears on save. Return focus to the
      // search field instead, even if the Library closes before the save.
      get('library-find').focus();
      this.app._openLibrary();
      this.app._setLibraryTab('mine');
      document.getElementById('lib-name').focus();
    };
    get('back').onclick = () => { this.stopChoosing(); this.root.dataset.view = 'pair'; this.title(); };
    get('close').onclick = () => this.hide();
    get('cancel').onclick = () => this.cancel();
    get('keep').onclick = () => {
      if (this.pause) return;
      const pair = this.session.keep();
      if (!this.stops.includes(pair)) {
        const n = this.stops.push(pair), li = this.clone('pair'), button = li.firstElementChild;
        button.dataset.pair = n;
        const name = this.session.source(1).name;
        const linked = pair.link ? 'Linked ' + pair.link.map(x => x.value).join(' | ') + ' · ' : '';
        button.querySelector('b').textContent = '#' + n + ' ' + (pair.link ? '↔ ' : '') + name;
        const details = pair.map((side, i) => {
          const { reading, cue, detail } = ComparisonView.keptReading(side);
          const span = button.querySelectorAll('span')[i];
          span.textContent = reading;
          if (cue) {
            const tag = document.createElement('small');
            tag.textContent = cue;
            span.after(tag);
          }
          return (i ? 'Library: ' : 'Canvas: ') + detail;
        });
        button.title = linked + name + ': ' + details.join(' / ');
        button.setAttribute('aria-label', 'Recall ' + n + ': ' + button.title);
        button.onclick = () => this.restore(this.session.recall(pair));
        this.distinguishStops(button, pair, name);
        const toggle = li.querySelector('[data-overlay]');
        li.prepend(toggle);
        toggle.onclick = () => {
          if (this.session.busy || this.holding || this.pause) return;
          this.root.querySelector('[data-picking] [aria-expanded=true]')?.click();
          this.overlay = this.overlay?.stop === pair ? null : { stop: pair };
          this.show(this.session.current);
          if (this.overlay) {
            const side = this.el('sides').children[this.overlay.side];
            this.el('overlay', side).scrollIntoView({block:'nearest'});
            this.app._announce(toggle.title + ', ' + this.el('kept-jump', side).textContent);
          }
        };
        get('pairs').append(li);
        get('pairs').scrollLeft = get('pairs').scrollWidth;
      }
      this.show(pair);
    };
    get('undo').onclick = () => this.restore(this.session.undoRecall());
    this.root.onkeydown = e => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (this.nearOpen) { e.preventDefault(); return this.closeNear(true); }
      if (this.pause) { e.preventDefault(); return this.closePause(true); }
      if (this.holding) { e.preventDefault(); return this.releaseHold(); }
      if (this.shared) { e.preventDefault(); return this.closeShared(true); }
      if (this.lineup) { e.preventDefault(); return this.closeLineup(true); }
      if (this.drag) {
        e.preventDefault();
        return this.drag.cancel();
      }
      const side = e.target.closest('[data-picking]');
      if (side) side.querySelector('[aria-expanded=true]').click();
      else if (this.session?.busy) this.cancel();
      else if (this.root.dataset.view === 'choose' && this.session) get('back').click();
      else if (this.overlay) this.el('kept-close',this.el('sides').children[this.overlay.side]).click();
      else this.hide();
    };
  }

  bindLink() {
    const hold = this.el('hold');
    const toggle = on => {
      if (this.session.busy || this.holding || this.drag || this.shared || this.lineup || this.pause) return;
      this.restore(this.session.linkValues(on), false);
      this.el(on ? 'hold' : 'link').focus();
    };
    this.el('link').onclick = () => toggle(true);
    this.el('unlink').onclick = () => toggle(false);
    const start = id => {
      if (this.holding || this.drag || this.shared || this.lineup || this.pause) return;
      const picker = this.root.querySelector('[data-picking] [aria-expanded=true]');
      if (picker) picker.click();
      const pair = this.session?.linkedPreview();
      if (!pair) return;
      hold.focus({ preventScroll: true });
      this.holding = { id };
      hold.setAttribute('aria-pressed', 'true');
      this.el('sides').inert = this.root.querySelector('.dia-kept').inert = true;
      this.paint(pair);
      this.app._announce(pair.map(x => x.listener.label + ' at step ' + x.at + ': ' +
        (x.trial[x.at] == null ? 'ended' : fmtStat(x.trial[x.at]))).join('. '));
    };
    hold.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      hold.setPointerCapture(e.pointerId);
      start(e.pointerId);
    };
    hold.onpointerup = hold.onpointercancel = hold.onlostpointercapture = e => {
      if (this.holding?.id === e.pointerId) this.releaseHold();
    };
    hold.onkeydown = e => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) start(e.key);
    };
    hold.onkeyup = e => { if (this.holding?.id === e.key) this.releaseHold(); };
    hold.onblur = () => this.releaseHold();
    window.addEventListener('blur', () => this.releaseHold());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseHold(); });
  }

  releaseHold() {
    if (!this.holding) return;
    this.holding = null;
    this.el('hold').setAttribute('aria-pressed', 'false');
    this.el('sides').inert = this.root.querySelector('.dia-kept').inert = false;
    this.paint(this.session.current);
    this.app._announce('Returned to the previous readings');
  }

  bindShared() {
    const get = key => this.el(key), points = get('shared-points');
    get('shared').setAttribute('aria-expanded', 'false');
    get('shared').onclick = () => this.shared ? this.closeShared(true) : this.openShared();
    get('shared-back').onclick = () => this.closeShared(true);
    get('shared-jump').onclick = () => {
      const state = this.shared, first = state?.shown?.first;
      if (first == null || state.at === first) return;
      state.at = first;
      this.drawShared();
      this.app._announce('Both charts at step ' + first);
    };
    get('shared-try').onclick = () => {
      const sample = this.shared?.shown;
      if (!sample || this.session.busy) return;
      this.closeShared(true);
      // Keep both clocks and adopt the samples already heard, without a rerun.
      this.show(this.session.tryRates(sample));
      this.busy(false);
    };
    points.onkeydown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const buttons = [...points.children], i = buttons.indexOf(e.target.closest('[data-rate]'));
      if (i < 0) return;
      const to = { ArrowLeft: Math.max(0, i-1), ArrowRight: Math.min(buttons.length-1, i+1),
        Home: 0, End: buttons.length-1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      buttons[to].focus();
      this.audition(to);
    };
  }

  // Samples stay in this state only. The session's pair, link and steps, and
  // the editable draft, do not change until Try both.
  async openShared() {
    const session = this.session, get = key => this.el(key);
    if (!session?.current || session.busy || this.holding || this.drag || this.lineup || this.pause || !session.commonRates().length) return;
    if (this.root.querySelector('[data-picking]')) return;
    const pair = session.current, trigger = get('shared'), status = get('shared-status');
    const state = this.shared = { samples: null, shown: null, at: null };
    const stale = () => this.shared !== state || this.session !== session || session.current !== pair;
    get('sides').inert = this.root.querySelector('.dia-kept').inert = true;
    for (const key of ['link', 'hold', 'unlink']) get(key).disabled = true;
    trigger.setAttribute('aria-expanded', 'true');
    trigger.focus({ preventScroll: true });
    const sources = [0,1].map(i => session.source(i));
    const names = get('shared-names');
    const settings = document.createElement('span');
    settings.textContent = pair.map((x,i) => sources[i].name + ': ' + x.control.owner + ' ' + x.control.label +
      ', listening to ' + x.listener.label).join(' | ');
    names.replaceChildren(settings);
    if (sources[0].seed !== sources[1].seed) {
      // On its own, so a long setting name cannot cut it off.
      const seeds = document.createElement('strong');
      seeds.textContent = ' · Seeds differ: ' + sources.map(x => x.seed).join(' / ');
      names.append(seeds);
    }
    names.title = names.textContent;
    get('shared-points').replaceChildren();
    get('shared-reading').textContent = get('shared-reading').title = '';
    get('shared-jump').hidden = true;
    get('shared-try').disabled = true;
    get('shared-try').textContent = 'Use on both';
    status.textContent = 'Measuring…';
    get('shared-panel').hidden = false;
    let samples;
    try {
      samples = await session.sampleRates(stale, (done,total) => {
        if (!stale()) status.textContent = 'Measuring ' + done + '/' + total;
      });
    } catch (e) {
      if (!stale()) status.textContent = 'Cannot measure shared rates: ' + e.message;
      return;
    }
    if (this.shared !== state) return;
    if (!samples || stale()) return this.closeShared();
    state.samples = samples;
    const counts = { split:0, match:0, partial:0 };
    const buttons = samples.map((sample,i) => {
      const { value, first, last } = sample, result = ComparisonView.sharedResult(sample);
      counts[result]++;
      if (sample.incomplete && result === "split") counts.partial++;
      const b = document.createElement('button'), rate = document.createElement('b'), cue = document.createElement('small');
      b.type = 'button';
      b.className = 'btn';
      b.dataset.rate = value;
      b.dataset.result = result;
      b.setAttribute('aria-pressed', 'false');
      rate.textContent = value;
      // The mark and step say the result without its color.
      cue.textContent = result === 'split' ? 'split @' + first : result === 'match' ? 'same' : last < 0 ? 'no data' : 'ends @' + last;
      b.append(rate, ' ', cue);
      b.title = 'Rate ' + value + ' · ' + ComparisonView.sharedHistory(sample);
      b.setAttribute('aria-label', b.title);
      b.onclick = () => this.audition(i);
      return b;
    });
    get('shared-points').replaceChildren(...buttons);
    get('shared-reading').textContent = 'Choose a rate to preview both diagrams. Each chart has its own vertical scale.';
    status.textContent = samples.length + ' rates: ' + counts.split + ' split, ' + counts.match + ' match' +
      (counts.partial ? ', ' + counts.partial + ' partial' : '');
    const start = Math.max(0, samples.findIndex(x => x.value === pair[0].value));
    buttons.forEach((b,i) => { b.tabIndex = i === start ? 0 : -1; });
    // Do not pull focus from anything chosen while the rates were measured.
    if (document.activeElement === trigger) buttons[start]?.focus({ preventScroll: true });
  }

  static sharedResult({first, incomplete}) { return first != null ? 'split' : incomplete ? 'partial' : 'match'; }

  static sharedHistory({first, again, last, incomplete}) {
    if (last < 0) return 'No shared readings';
    const history = first == null ? 'Same through ' + last :
      'Split at ' + first + (again == null ? ', no return through ' + last : ', same again at ' + again);
    return history + (incomplete ? ' · Incomplete, last shared step ' + last : '');
  }

  audition(i) {
    const state = this.shared, sample = state?.samples?.[i];
    if (!sample) return;
    if (state.shown !== sample) state.at = null; // Back to the local steps.
    state.shown = sample;
    this.drawShared();
  }

  drawShared() {
    const { samples, shown, at } = this.shared, { pair, value, first, again, last, incomplete } = shown;
    const get = key => this.el(key);
    [...get('shared-points').children].forEach((b,i) => {
      b.setAttribute('aria-pressed', String(samples[i] === shown));
      b.tabIndex = samples[i] === shown ? 0 : -1;
    });
    const t = first ?? last, raw = pair.map(x => x.trial[t]);
    const read = v => Number.isFinite(v) ? fmtStat(v) : 'Missing';
    // Rounding should not make a split look equal.
    const exact = first != null && read(raw[0]) === read(raw[1]);
    const lead = document.createElement('strong');
    lead.textContent = 'Rate ' + value + ' · ' + (first != null ? 'splits at step ' + first : last < 0 ? 'no shared readings' :
      incomplete ? 'no split, readings end at step ' + last : 'same through step ' + last);
    const text = format => (t < 0 ? '' : (first != null ? ' · At the split: ' : ' · Step ' + t + ': ') + pair.map((x,i) =>
      this.session.source(i).name + ' ' + x.listener.label + ' ' + format(raw[i])).join(' | ')) +
      (first == null ? '' : again == null ? ' · No return through ' + last : ' · Same again at ' + again) +
      (first != null && incomplete ? ' · Incomplete, last shared step ' + last : '');
    const out = get('shared-reading'), jump = get('shared-jump');
    out.replaceChildren(lead, text(exact ? String : read));
    out.title = lead.textContent + text(String) + ' · Each chart has its own vertical scale';
    jump.hidden = first == null;
    jump.textContent = (at === first ? 'At split ' : 'Jump to split ') + first;
    jump.setAttribute('aria-disabled', String(at === first));
    get('shared-try').disabled = false;
    get('shared-try').textContent = 'Use ' + value + ' on both';
    this.paint(at == null ? pair : pair.map(x => ({ ...x, at })));
    // The split is marked before a jump. The next paint takes the mark away.
    if (first != null) pair.forEach((x,i) => {
      const mark = document.createElementNS('http://www.w3.org/2000/svg','path');
      mark.setAttribute('class','dia-split');
      mark.setAttribute('vector-effect','non-scaling-stroke');
      mark.setAttribute('d','M' + (300*first/x.steps) + ' 0V100');
      this.el('plot',this.el('sides').children[i]).querySelector('svg').append(mark);
    });
  }

  closeShared(focus = false) {
    const state = this.shared;
    if (!state) return;
    this.shared = null; // Also makes a scan in progress stale.
    const get = key => this.el(key);
    get('shared-panel').hidden = true;
    get('shared-points').replaceChildren();
    get('shared').setAttribute('aria-expanded', 'false');
    get('sides').inert = this.root.querySelector('.dia-kept').inert = false;
    for (const key of ['link', 'hold', 'unlink']) get(key).disabled = false;
    const pair = this.session?.current;
    if (pair) {
      this.updateLink(pair);
      if (state.shown) this.paint(pair);
    }
    if (focus) get('shared').focus({ preventScroll: true });
  }

  bindLineup() {
    const get = key => this.el(key);
    get('lineup').onclick = () => this.lineup ? this.closeLineup(true) : this.openLineup();
    get('lineup-exit').onclick = () => this.closeLineup(true);
    for (const [key, by] of [['lineup-prev', -1], ['lineup-next', 1]]) get(key).onclick = () => {
      if (!this.lineup || get(key).getAttribute('aria-disabled') === 'true') return;
      this.lineup.ordinal += by;
      this.drawLineup();
    };
    // A press on a locked chart leaves the keyboard on the page itself.
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !(this.lineup || this.pause) || e.target !== document.body || this.app._modalOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.nearOpen) this.closeNear(true);
      else if (this.pause) this.closePause(true);
      else this.closeLineup(true);
    }, true);
  }

  // Count the changes in Tried from each side's own step. Only the ordinal is
  // kept here: the session's cursors and any followed trace stay as they are.
  openLineup() {
    const session = this.session, get = key => this.el(key);
    if (!session?.current || session.busy || this.holding || this.drag || this.shared || this.pause) return;
    if (this.root.querySelector('[data-picking]')) return;
    this.lineup = { pair: session.current, ordinal: 0 };
    get('sides').inert = this.root.querySelector('.dia-kept').inert = true;
    get('lineup').setAttribute('aria-expanded', 'true');
    get('lineup-panel').hidden = false;
    this.root.dataset.lineup = '';
    this.resized();
    this.drawLineup();
    get('lineup-next').focus({ preventScroll: true });
    get('lineup-panel').scrollIntoView({ block: 'nearest' });
  }

  static lineupNote({state, at, limit, canNext}, ordinal) {
    if (state === 'ok' && !canNext) {
      if (limit === 'unknown') return 'Gap ahead';
      if (limit === 'ended') return 'Readings end early';
      return 'No later change';
    }
    return {
      unmatched: 'No change ' + ordinal + ', stays at ' + at,
      flat: 'No later change',
      ended: 'Readings end early',
      unknown: 'Missing readings'
    }[state] || (ordinal ? 'Change ' + ordinal : 'At origin');
  }

  drawLineup() {
    const { pair, ordinal } = this.lineup, get = key => this.el(key);
    const readings = pair.map(x => lineUpReading(x, x.at, ordinal));
    const rows = this.root.querySelectorAll('[data-dia=lineup-row]');
    const part = (tag, name, text, title = text) => {
      const el = document.createElement(tag);
      el.className = 'dia-lineup-' + name;
      el.textContent = text;
      el.title = title;
      return el;
    };
    const said = readings.map((r,i) => {
      const { at: origin, listener } = pair[i], source = this.session.source(i).name;
      const onset = (t, unknown) => t ?? (unknown ? 'unknown' : 'none');
      const shift = r.shift == null ? '' : ' (' + (r.shift > 0 ? '+' : '') + r.shift + ')';
      const first = 'First ' + onset(r.modelFirst, r.modelUnknown) + '→' + onset(r.trialFirst, r.trialUnknown) + shift;
      const steps = origin + '→' + r.at, gap = 'gap ' + (r.gap ?? 'n/a'), note = ComparisonView.lineupNote(r, ordinal);
      const who = document.createElement('div'), numbers = document.createElement('div');
      who.className = 'dia-lineup-who';
      who.append(part('small', 'source', source), ' ', part('b', 'name', listener.label));
      numbers.className = 'dia-lineup-numbers';
      numbers.append(part('span', 'first', first, 'First change from reset, Model → Tried'), ' ',
        part('span', 'steps', steps, 'Origin → step shown'), ' ',
        part('span', 'elapsed', '+' + r.elapsed, 'Steps since the origin'), ' ',
        part('span', 'gap', gap, 'Steps since the previous change. The first counts from the origin'));
      rows[i].dataset.state = r.state;
      rows[i].setAttribute('aria-label', source + ', ' + listener.label);
      rows[i].replaceChildren(who, ' ', numbers, ' ', part('span', 'note', note));
      return source + ' ' + listener.label + ': ' + first + ', ' + steps + ', elapsed ' + r.elapsed + ', ' + gap + ', ' + note;
    });
    get('lineup-at').textContent = ordinal ? 'Change ' + ordinal : 'Origin';
    get('lineup-prev').setAttribute('aria-disabled', String(!ordinal));
    get('lineup-next').setAttribute('aria-disabled', String(!readings.some(r => r.canNext)));
    this.paint(pair.map((x,i) => ({ ...x, at: readings[i].at })));
    pair.forEach((x,i) => {
      const svg = this.el('plot', this.el('sides').children[i]).querySelector('svg');
      const mark = (name, d) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg','path');
        path.setAttribute('class', name);
        path.setAttribute('vector-effect','non-scaling-stroke');
        path.setAttribute('d', d);
        svg.append(path);
      };
      mark('dia-ticks', traceChanges(x.trial).map(t => 'M' + (300*t/x.steps) + ' 0v7').join(''));
      mark('dia-origin', 'M' + (300*x.at/x.steps) + ' 0V100');
    });
    this.app._announce(said.join('. '));
  }

  closeLineup(focus = false) {
    if (!this.lineup) return;
    this.lineup = null;
    const get = key => this.el(key);
    get('lineup-panel').hidden = true;
    for (const row of this.root.querySelectorAll('[data-dia=lineup-row]')) row.replaceChildren();
    get('lineup').setAttribute('aria-expanded', 'false');
    get('sides').inert = this.root.querySelector('.dia-kept').inert = false;
    delete this.root.dataset.lineup;
    this.resized();
    // Draws the steps from before, with the trace that was followed.
    if (this.session?.current) this.paint(this.session.current);
    if (focus) get('lineup').focus({ preventScroll: true });
  }

  bindPause() {
    const get = key => this.el(key);
    get('pause-exit').onclick = () => this.closePause(true);
    get('pause-duration').oninput = e => this.turnPause(e.target.valueAsNumber);
    get('pause-step').oninput = e => this.inspectPause(this.pause?.side, e.target.valueAsNumber);
    get('pause-join').onclick = () => this.joinPause();
    get('pause-next').onclick = () => {
      const state = this.pause;
      if (!state) return;
      const part = state.parts[state.side];
      part.index = (part.index + 1) % part.inputs.length;
      this.turnPause(0); // A duration belongs to the wire it was turned on.
      this.app._announce('Input ' + part.inputs[part.index].name + ', not paused');
    };
  }

  bindDelivery(side, i) {
    const get = key => this.el(key, side);
    const say = () => this.app._announce(get('delivery').textContent);
    get('delivery-step').oninput = e => this.inspectPause(i, e.target.valueAsNumber);
    get('retune').oninput = e => this.retunePause(i, e.target.valueAsNumber);
    get('retune-reset').onclick = () => {
      if (get('retune-reset').getAttribute('aria-disabled') === 'true') return;
      this.retunePause(i);
      this.app._announce(get('retune-label').textContent + ' back to ' + get('retune-value').textContent);
    };
    get('slide').oninput = e => this.slidePause(i, e.target.valueAsNumber);
    get('slide-reset').onclick = () => {
      const state = this.pause;
      if (!state?.joined) return;
      if (get('slide-reset').getAttribute('aria-disabled') === 'true') {
        if (!get('slide-note').hidden) this.app._announce(get('slide-note').textContent);
        return;
      }
      this.slidePause(i, state.pair[i].at);
      this.app._announce(state.session.source(i).name + ' pause back to after step ' + state.pair[i].at);
    };
    get('delivery-input-next').onclick = () => {
      const part = this.pausePart(i);
      if (!part) return;
      part.index = (part.index + 1) % part.inputs.length;
      // The duration belongs to both sides, so it stays. Both are measured again.
      this.turnPause(this.pause.duration);
      this.app._announce('Input ' + part.inputs[part.index].name);
    };
    get('delivery-wire').onclick = () => {
      const part = this.pausePart(i), { outputs, index } = ComparisonView.outputOf(part);
      if (outputs.length < 2) return;
      this.closeNear(); // The grid was sampled with the output from before.
      part.output = outputs[(index + 1) % outputs.length].id;
      this.drawDelivery(part);
      say();
    };
    get('delivery-jump').onclick = () => {
      const part = this.pausePart(i), jump = get('delivery-jump');
      if (!part || jump.getAttribute('aria-disabled') === 'true') return;
      const to = Number(jump.dataset.step);
      part.back = part.back == null ? part.at : null;
      this.inspectPause(i, to);
      say();
    };
    this.bindNear(side, i);
  }

  bindNear(side, i) {
    const get = key => this.el(key, side), grid = get('near-grid');
    get('nearby').onclick = () => this.openNear(i);
    get('near-close').onclick = () => this.closeNear(true);
    get('near-try').onclick = () => this.tryNear();
    get('near-back').onclick = () => this.backNear();
    const cellOf = e => {
      const button = e.target.closest('button[data-origin]');
      return button && { origin: Number(button.dataset.origin), offset: Number(button.dataset.offset) };
    };
    const select = e => {
      const cell = cellOf(e);
      if (cell) this.selectNear(cell);
    };
    grid.addEventListener('focusin', select);
    grid.onclick = e => {
      select(e);
      e.target.closest('button[data-origin]')?.focus({ preventScroll: true }); // Safari does not focus a pressed button.
    };
    // The mouse only reads. What Try would use stays the selected cell.
    grid.onpointerover = e => {
      const cell = e.pointerType !== 'touch' && cellOf(e);
      if (cell) this.drawNearDetail(cell);
    };
    grid.onpointerleave = () => this.drawNearDetail();
    grid.onkeydown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const cell = cellOf(e), rows = this.near?.rows;
      if (!cell || !rows) return;
      const row = rows.findIndex(x => x.origin === cell.origin);
      const to = { ArrowLeft: [row, cell.offset-1], ArrowRight: [row, cell.offset+1], ArrowUp: [row-1, cell.offset],
        ArrowDown: [row+1, cell.offset], Home: [row, 1], End: [row, 8] }[e.key];
      if (!to) return;
      e.preventDefault();
      e.stopPropagation();
      const origin = rows[Math.min(rows.length-1, Math.max(0, to[0]))].origin;
      this.nearCell({ origin, offset: Math.min(8, Math.max(1, to[1])) })?.focus();
    };
  }

  // The grid is in place of a chart. After Try it only waits for the way back.
  get nearOpen() { return !!this.near && !this.near.saved; }

  nearCell({ origin, offset }) {
    return this.el('near-grid', this.el('sides').children[this.near.side])
      .querySelector('[data-origin="' + origin + '"][data-offset="' + offset + '"]');
  }

  // Why there is nothing to sample around the start on this side.
  nearReason(part) {
    const { joined, duration, error, parts } = this.pause;
    if (!joined) return 'Join both sides first';
    if (error) return 'The pause could not be measured';
    if (!parts.every(x => x.result)) return 'Wait for both sides to be measured';
    if (!ComparisonView.outputOf(part).outputs.length) return 'No output to follow';
    return duration ? '' : 'Pause for at least one step first';
  }

  // Sample the chosen output for the starts around this one. Runs once, on
  // request. Everything after that reads the returned rows.
  async openNear(i) {
    const part = this.pausePart(i);
    if (!part || this.drag) return;
    const reason = this.nearReason(part);
    if (reason) return this.app._announce(reason);
    this.closeNear(); // One side at a time.
    const state = this.pause, { session, pair, duration } = state, { origin, value } = part;
    const { outputs, index } = ComparisonView.outputOf(part), output = outputs[index];
    const near = this.near = { side: i, rows: null, selected: null, saved: null, trying: false };
    const live = () => this.near === near && this.pause === state && this.session === session && session.current === pair;
    const side = this.el('sides').children[i], get = key => this.el(key, side), panel = get('near-panel');
    get('near-output').textContent = output.name;
    get('near-scope').textContent = '· First 8 steps after each start' + (duration > 8 ? ', the pause of ' + duration + ' goes on' : '');
    get('near-status').textContent = 'Measuring nearby starts…';
    panel.setAttribute('aria-busy', 'true');
    this.placeNear();
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
    let rows = null, error = '';
    try {
      rows = await session.nearbyPauses(i, part.inputs[part.index].id, output.id, duration, origin, live, value);
      if (rows && !rows.length) error = 'no start fits';
    } catch (e) {
      error = e.message || 'unknown error';
    }
    if (!live()) {
      if (this.near === near) this.closeNear();
      return;
    }
    if (!rows && !error) return this.closeNear(panel.contains(document.activeElement));
    panel.setAttribute('aria-busy', 'false');
    if (error) {
      get('near-status').textContent = 'Cannot measure nearby starts: ' + error;
      return;
    }
    near.rows = rows;
    get('near-status').textContent = '';
    this.drawNearGrid(origin, output.name);
    this.selectNear({ origin: (rows.find(x => x.origin === origin) ?? rows[0]).origin, offset: 1 });
    // Do not pull focus from anything chosen while the starts were measured.
    if (document.activeElement === panel) this.nearCell(near.selected).focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
    this.app._announce('Nearby starts measured for ' + output.name);
  }

  drawNearGrid(current, name) {
    const { side: i, rows } = this.near, get = key => this.el(key, this.el('sides').children[i]), grid = get('near-grid');
    const make = (tag, text, attrs = {}) => {
      const el = document.createElement(tag);
      el.textContent = text;
      for (const [key, v] of Object.entries(attrs)) el.setAttribute(key, v);
      return el;
    };
    const head = make('thead', ''), body = make('tbody', ''), top = make('tr', '');
    top.append(make('th', 'After', { scope: 'col', title: 'The pause starts after this step' }));
    for (let n = 1; n <= 8; n++) top.append(make('th', '+' + n, { scope: 'col', title: n + (n === 1 ? ' step' : ' steps') + ' after the start' }));
    head.append(top);
    for (const { origin, cells } of rows) {
      const row = make('tr', '', { 'data-row': origin }), start = make('th', origin, { scope: 'row' });
      if (origin === current) {
        row.dataset.current = '';
        start.title = 'The start on the chart now';
        start.append(' ', make('small', 'now'));
      }
      row.append(start);
      cells.forEach((cell, n) => {
        const td = make('td', '', { role: 'gridcell' });
        td.append(make('button', '', { type: 'button', tabindex: -1, 'data-origin': origin, 'data-offset': n+1,
          'data-kind': cell.kind, 'aria-pressed': 'false', 'aria-label': this.nearText({ origin, offset: n+1 }) }));
        td.firstChild.append(make('i', '', { 'data-mark': cell.kind, 'aria-hidden': 'true' }));
        row.append(td);
      });
      body.append(row);
    }
    grid.setAttribute('aria-label', name + ', paused against Tried, by start and steps since');
    grid.replaceChildren(head, body);
    grid.hidden = get('near-key').hidden = get('near-try').hidden = false;
  }

  nearText({ origin, offset }) {
    const { rows, side } = this.near, { step, tried, paused, kind } = rows.find(x => x.origin === origin).cells[offset-1];
    const where = 'After ' + origin + ' · Step ' + step + ' (+' + offset + ') · ';
    if (kind === 'end') return where + 'After the end, the run stops at ' + this.pause.pair[side].steps;
    // Drop floating-point noise, unless it is all that tells the two apart.
    const neat = v => String(Number(v.toPrecision(12)));
    const known = Number.isFinite(tried) && Number.isFinite(paused);
    const exact = known && kind !== 'same' && neat(tried) === neat(paused);
    const read = v => !Number.isFinite(v) ? 'Missing' : exact ? String(v) : neat(v);
    return where + 'Tried ' + read(tried) + ' → paused ' + read(paused) + ' · ' +
      { less: 'Less', more: 'More', same: 'Same', missing: 'Cannot compare' }[kind];
  }

  drawNearDetail(cell = this.near?.selected) {
    if (!this.near?.rows || !cell) return;
    this.el('near-detail', this.el('sides').children[this.near.side]).textContent = this.nearText(cell);
  }

  // Selecting never measures anything and leaves the timing as it is.
  selectNear(cell) {
    const near = this.near;
    if (!near?.rows) return;
    near.selected = cell;
    const get = key => this.el(key, this.el('sides').children[near.side]), chosen = this.nearCell(cell);
    for (const button of get('near-grid').querySelectorAll('button')) {
      button.tabIndex = button === chosen ? 0 : -1;
      button.setAttribute('aria-pressed', String(button === chosen));
    }
    for (const row of get('near-grid').querySelectorAll('[data-row]'))
      row.toggleAttribute('data-selected', Number(row.dataset.row) === cell.origin);
    const current = cell.origin === this.pause.parts[near.side].origin, button = get('near-try');
    button.textContent = current ? 'Current start' : 'Try after ' + cell.origin;
    button.title = current ? 'Choose another row to try its start' : 'Show the full chart with the pause after step ' + cell.origin;
    button.setAttribute('aria-disabled', String(current));
    this.drawNearDetail();
  }

  // Show the grid, or the chart with the way back to the grid.
  placeNear() {
    const { side: i } = this.near, side = this.el('sides').children[i], open = this.nearOpen;
    side.toggleAttribute('data-near', open);
    this.el('near-panel', side).hidden = !open;
    this.el('near-back', side).hidden = open;
    this.resized();
  }

  tryNear() {
    const near = this.near, state = this.pause;
    if (!state || !near?.rows || near.saved || this.drag) return;
    const { side: i, selected: { origin } } = near;
    if (origin === state.parts[i].origin || origin > this.slideMax(i)) return;
    // The results from before go along, so the way back needs no run.
    near.saved = state.parts.map(({ origin, at, back, result, outputs, output, entry, tuned, lo, hi }) =>
      ({ origin, at, back, result, outputs, output, entry, tuned: tuned && { ...tuned }, lo, hi }));
    this.placeNear();
    near.trying = true; // The one change of timing that keeps the grid.
    this.slidePause(i, origin);
    near.trying = false;
    const side = this.el('sides').children[i];
    this.el('near-back', side).focus({ preventScroll: true });
    side.scrollIntoView({ block: 'nearest' });
    this.app._announce(state.session.source(i).name + ' pause after step ' + origin);
  }

  backNear() {
    const near = this.near, state = this.pause;
    if (!state || !near?.saved || this.drag) return;
    state.pass = {}; // Drops a Try that is still being measured.
    state.error = null;
    state.parts.forEach((part, i) => Object.assign(part, near.saved[i]));
    near.saved = null;
    this.el('pause-panel').setAttribute('aria-busy', 'false');
    this.drawPause();
    this.placeNear();
    this.selectNear(near.selected);
    this.nearCell(near.selected).focus({ preventScroll: true });
    this.el('near-panel', this.el('sides').children[near.side]).scrollIntoView({ block: 'nearest' });
    this.app._announce('Back to nearby starts, pause after step ' + state.parts[near.side].origin);
  }

  // Leaves the timing on the chart as it is, and forgets the samples.
  closeNear(focus = false) {
    const near = this.near;
    if (!near) return;
    this.near = null; // Also makes a scan in progress stale.
    const side = this.el('sides').children[near.side], get = key => this.el(key, side);
    side.removeAttribute('data-near');
    get('near-panel').setAttribute('aria-busy', 'false');
    for (const key of ['near-panel', 'near-back', 'near-grid', 'near-key', 'near-try']) get(key).hidden = true;
    get('near-grid').replaceChildren();
    get('near-detail').textContent = get('near-status').textContent = '';
    this.resized();
    if (focus) get('nearby').focus();
  }

  // What is read on a side that is paused. Undefined: that side is not paused.
  pausePart(i) {
    const state = this.pause;
    return state && (state.joined || state.side === i) ? state.parts[i] : undefined;
  }

  // Keep only the latest entry run per side, not a full set of traces for
  // every duration or origin crossed while dragging.
  static pauseEntry(part, duration) {
    const entry = part.entry;
    return entry?.duration === duration && entry.origin === part.origin &&
      entry.inputId === part.inputs[part.index].id ? entry : null;
  }

  // The last step a pause can start after. Without one there is still a step left to pause.
  slideMax(i) {
    const { pair, duration } = this.pause;
    return pair[i].steps - Math.max(1, duration);
  }

  // Why this side cannot go back to its entry step. The pause is never clipped to fit.
  entryReason(i) {
    const { pair, duration } = this.pause, { at, steps } = pair[i], left = steps - at;
    return duration > left ? 'the pause takes ' + duration + ' steps and only ' + left + (left === 1 ? ' is' : ' are') +
      ' left after entry step ' + at + '. Shorten it to ' + left + ' or Exit' : '';
  }

  // Move the start of the pause on one joined side. The step read there, the
  // setting, the chosen wires and the other side stay as they are.
  slidePause(i, origin) {
    const state = this.pause, part = state?.parts[i];
    if (!state?.joined || !Number.isInteger(origin) || origin < 0 || origin > this.slideMax(i) || origin === part.origin) return;
    part.origin = origin;
    part.back = null; // That jump was to a change with another timing.
    this.turnPause(state.duration, i);
  }

  drawSlide(part) {
    const { pair, duration, session } = this.pause, { side: i, origin } = part, { at: entry, steps } = pair[i];
    const get = key => this.el(key, this.el('sides').children[i]), rail = get('slide-rail'), range = get('slide');
    const reset = get('slide-reset'), note = get('slide-note'), name = session.source(i).name, max = this.slideMax(i);
    const moved = origin !== entry, reason = moved ? this.entryReason(i) : '';
    const span = (origin+1) + (duration > 1 ? '–' + (origin+duration) : '');
    const text = 'After ' + origin + ' · Pauses ' + (duration ? span : 'no steps');
    for (const [key, t] of [['--from', origin], ['--span', duration], ['--entry', entry]])
      rail.style.setProperty(key, 100*t/steps + '%');
    rail.style.setProperty('--reach', max/steps);
    rail.toggleAttribute('data-moved', moved);
    rail.setAttribute('aria-label', 'Pause timing, ' + name);
    get('slide-text').textContent = text;
    range.max = max;
    range.value = origin;
    range.title = 'Drag to move the start of the pause on ' + name + '. Arrow keys: one step';
    range.setAttribute('aria-label', 'Pause starts after step, ' + name);
    range.setAttribute('aria-valuetext', text.replace(' · ', ', ').replace('–', ' to ') + (moved ? ', entry step ' + entry : ''));
    reset.textContent = 'Reset to ' + entry;
    reset.title = reason ? 'Cannot reset: ' + reason : 'Start the pause on ' + name + ' after entry step ' + entry + ' again. Only the timing changes';
    reset.setAttribute('aria-label', reset.textContent + ' · ' + reset.title);
    reset.setAttribute('aria-disabled', String(!moved || !!reason));
    note.hidden = !reason;
    note.textContent = reason && 'Cannot reset: ' + reason;
  }

  // Turn one joined side's own setting from reset on, for this preview only.
  // No value, or the slider back where it was: the entry result again.
  retunePause(i, v) {
    const state = this.pause;
    if (!state?.joined || Number.isNaN(v) || state.parts[1-i].value !== undefined) return;
    const part = state.parts[i], { baseline } = state.pair[i];
    // Preserve small fractional turns, especially zero on a low-rate input.
    const value = v === part.notch ? undefined : v;
    if (value === part.value) return this.drawRetune(part);
    part.value = value;
    part.tuned = value === undefined ? null : part.tuned ?? { lo: Math.min(...baseline), hi: Math.max(...baseline) };
    part.back = null; // That jump was to a change in other readings.
    this.turnPause(state.duration, i);
  }

  drawRetune(part) {
    const { pair, parts, session } = this.pause, i = part.side, { control, value: entry } = pair[i];
    const get = key => this.el(key, this.el('sides').children[i]), range = get('retune'), reset = get('retune-reset');
    const changed = part.value !== undefined, locked = parts[1-i].value !== undefined, value = part.value ?? entry;
    const name = control.owner + ' ' + control.label;
    // Rounding should not make a turn look like the entry value.
    const exact = changed && fmtStat(value) === fmtStat(entry);
    const read = v => exact ? String(v) : fmtStat(v);
    const note = changed ? 'Temporary from reset' : locked ? 'Restore ' + session.source(1-i).name + ' first' : 'Entry value';
    get('retune-row').toggleAttribute('data-changed', changed);
    get('retune-row').setAttribute('aria-label', 'Temporary setting, ' + session.source(i).name);
    get('retune-label').textContent = control.label;
    get('retune-label').title = name;
    get('retune-value').textContent = changed ? read(entry) + ' → ' + read(value) : read(entry);
    get('retune-note').textContent = get('retune-note').title = note;
    range.value = value;
    range.disabled = locked;
    range.title = locked ? note + '. One side is turned at a time' : 'Turn ' + name + ' from reset, for this preview only';
    range.setAttribute('aria-label', name);
    range.setAttribute('aria-valuetext', value + ', ' + note);
    reset.title = 'Back to ' + name + ' ' + entry;
    reset.setAttribute('aria-disabled', String(!changed));
  }

  // The chosen output, known by its wire. The names stay while it is measured again.
  static outputOf(part) {
    const outputs = part?.outputs || [];
    return { outputs, index: Math.max(0, outputs.findIndex(x => x.id === part.output)) };
  }

  // Why the other side cannot take part. Never shorten the pause to make it fit.
  pauseJoinReason() {
    const { pair, parts, side, duration } = this.pause, { listener, steps } = pair[1-side];
    const { inputs, origin } = parts[1-side], left = steps - origin;
    if (!inputs.length) return 'no fixed input to pause for ' + listener.label;
    if (!left) return 'it is at its last step, ' + steps;
    if (duration > left) return 'this pause takes ' + duration + ' steps and only ' + left + (left === 1 ? ' is' : ' are') +
      ' left after step ' + origin;
    return '';
  }

  // Join or leave the other side. Only the duration is shared. Each side keeps
  // its own step, input and output, also while it is not joined.
  joinPause() {
    const state = this.pause;
    if (!state) return;
    if (state.joined ? this.entryReason(state.side) : this.pauseJoinReason()) {
      if (state.joined) this.app._announce(this.el('pause-leave-note').textContent);
      return;
    }
    this.closeNear();
    const get = key => this.el(key), sides = [...get('sides').children], side = sides[state.side], other = sides[1-state.side];
    const plot = this.el('plot', other), panel = get('pause-panel');
    const joined = state.joined = !state.joined;
    this.drag = null;
    if (joined) {
      if (other.dataset.picking) other.querySelector('[data-pick][aria-expanded=true]').click();
      state.before = { nodes: [...plot.childNodes], follow: plot.dataset.follow };
      other.dataset.pausing = '';
      get('sides').before(panel);
      state.parts.forEach((part,i) => {
        const { control: c, value } = state.pair[i], range = this.el('retune', sides[i]);
        range.min = c.min;
        range.max = c.max;
        range.step = WIRE_KNOBS.includes(c.key) && c.key !== 'interval' ? 'any' : 1;
        range.value = value;
        part.notch = range.valueAsNumber; // Where the slider can show the entry value.
      });
    } else {
      for (const part of state.parts) if (part.value !== undefined || part.origin !== state.pair[part.side].at) {
        part.origin = state.pair[part.side].at;
        part.value = undefined;
        part.tuned = part.back = null;
        part.result = ComparisonView.pauseEntry(part, state.duration);
        part.outputs = part.result?.outputs ?? part.outputs;
      }
      // The chart as it was, with an overlay or the trace that was followed.
      plot.replaceChildren(...state.before.nodes);
      if (state.before.follow) plot.dataset.follow = state.before.follow;
      delete other.dataset.pausing;
      this.el('plot', side).after(panel);
    }
    other.inert = !joined;
    for (const part of other.querySelectorAll('.dia-name, .dia-picks')) part.inert = joined;
    for (const x of sides) for (const key of ['delivery-panel', 'retune-row', 'slide-rail']) this.el(key, x).hidden = !joined;
    this.root.dataset.pause = joined ? 'joined' : '';
    const horizon = i => state.pair[i].steps - state.parts[i].origin;
    get('pause-duration').max = joined ? Math.min(horizon(0), horizon(1)) : horizon(state.side);
    this.resized();
    if (!joined && state.parts[state.side].result) {
      state.pass = {}; // Also drops a turn of the other side still being measured.
      state.error = null;
      panel.setAttribute('aria-busy', 'false');
      this.drawPause(); // Already measured with this duration.
    } else this.turnPause(state.duration);
    get('pause-join').focus({ preventScroll: true }); // Moving the panel dropped it.
    (joined ? panel : side).scrollIntoView({ block: 'nearest' });
    if (!joined) panel.scrollIntoView({ block: 'nearest' });
    const source = this.session.source(1-state.side), part = state.parts[1-state.side];
    this.app._announce(joined ? 'Joined ' + source.name + ', input ' + part.inputs[part.index].name : 'Left ' + source.name);
  }

  // From its own step. The duration and the steps read are kept here only: the
  // session's pair and cursors are not touched. The other side waits to be joined.
  openPause(i) {
    const session = this.session;
    if (!session?.current || session.busy || this.holding || this.drag || this.shared || this.lineup || this.pause) return;
    const pair = session.current, { at, steps, control, value } = pair[i];
    const parts = pair.map(({ at, baseline, trial }, side) => ({ side, inputs: session.pauseInputs(side), index: 0,
      origin: at, at, back: null, result: null, outputs: null, output: null,
      // A temporary value with a scale of its own, and the results without one.
      value: undefined, tuned: null, entry: null,
      lo: Math.min(...baseline, ...trial), hi: Math.max(...baseline, ...trial) }));
    if (!parts[i].inputs.length || at >= steps) return;
    this.root.querySelector('[data-picking] [aria-expanded=true]')?.click();
    const get = key => this.el(key), sides = [...get('sides').children], side = sides[i], panel = get('pause-panel');
    this.pause = { session, pair, side: i, parts, joined: false, duration: 0, pass: null, error: null };
    sides[1-i].inert = this.root.querySelector('.dia-kept').inert = true;
    for (const part of side.querySelectorAll('.dia-name, .dia-picks')) part.inert = true;
    get('pause-duration').max = steps - at;
    get('pause-step').max = steps;
    get('pause-from').textContent = 'from step ' + at + ', with ' + control.label + ' ' + value;
    get('pause-from').title = 'Tried: ' + control.owner + ' ' + control.label + ' ' + value + '. The pause starts after step ' + at;
    this.el('plot', side).after(panel);
    side.dataset.pausing = '';
    this.root.dataset.pause = '';
    panel.hidden = false;
    this.resized();
    this.turnPause(0);
    get('pause-duration').focus({ preventScroll: true });
    side.scrollIntoView({ block: 'nearest' });
    panel.scrollIntoView({ block: 'nearest' });
  }

  // `retuned` is the side whose setting or timing was moved. The other one keeps its result.
  async turnPause(duration, retuned = null) {
    const state = this.pause;
    if (!state) return;
    // Nearby starts belong to the inputs, settings and timing they were sampled with.
    if (!this.near?.trying) this.closeNear();
    const { session, pair, side, joined } = state, pass = state.pass = {}, panel = this.el('pause-panel');
    const live = () => this.pause === state && state.pass === pass && this.session === session && session.current === pair;
    state.duration = duration;
    state.error = null;
    for (const part of state.parts) if (retuned === null || retuned === part.side) part.result = null;
    panel.setAttribute('aria-busy', String(joined || duration > 0));
    if (!joined && !duration) {
      // No pause is the completed trial itself.
      state.parts[side].result = { duration, trial: pair[side].trial, zero: null, refill: null, incomplete: false };
      return this.drawPause();
    }
    // The side as it was on entry goes first, so a failed turn cannot hide it.
    const turned = part => part.value !== undefined;
    const parts = joined ? [...state.parts].sort((a,b) => turned(a) - turned(b)) : [state.parts[side]];
    const results = parts.map(part => part.result ??
      (joined && !turned(part) ? ComparisonView.pauseEntry(part, duration) : null));
    if (!results.every(Boolean)) {
      this.drawPause();
      // Coalesce rapid turns.
      await new Promise(done => setTimeout(done, 30));
      if (!live()) return;
    }
    for (const [i, part] of parts.entries()) {
      if (results[i]) continue;
      const input = part.inputs[part.index], { control: c } = pair[part.side], { value, origin } = part;
      let result = null, reason = '';
      try {
        if (value < c.min || value > c.max) throw RangeError('the range is ' + c.min + ' to ' + c.max);
        result = await session.previewPause(part.side, input.id, duration, live, value, origin);
        if (result && turned(part) && !result.triedTrial) throw Error('Tried reading unavailable');
      } catch (e) {
        result = null;
        reason = ': ' + (value === 0 && c.key === 'rate' && c.id === input.id ? 'no request on ' + input.name + ' to pause' : e.message);
      }
      if (!live()) return;
      if (!result) {
        state.error = 'Cannot measure ' + (joined ? session.source(part.side).name : 'this pause') +
          (turned(part) ? ' at ' + c.label + ' ' + value : '') + reason;
        break;
      }
      results[i] = { ...result, duration, origin, inputId: input.id };
      if (joined && !turned(part)) part.entry = results[i];
    }
    // Both sides or neither: two durations should never be side by side. Only a
    // failed temporary setting leaves the other side, measured with this duration.
    if (!state.error || parts.some(turned)) parts.forEach((part,i) => {
      if (!results[i]) return;
      part.result = results[i];
      part.outputs = results[i].outputs;
    });
    this.drawPause();
    panel.setAttribute('aria-busy', 'false');
  }

  // Reads the samples already measured, never a new run. The other side stays.
  inspectPause(i, t) {
    const part = this.pausePart(i);
    if (!part || part.at === t) return;
    part.at = t;
    if (this.pause.joined) this.drawDelivery(part);
    else this.drawPause();
  }

  // What was sampled, and when. Other wires and settings act as well, so this
  // never says that the pause made a reading change.
  static pauseText({ trial, zero, refill, incomplete, duration }, at, origin, steps) {
    const read = t => Number.isFinite(trial[t]) ? fmtStat(trial[t]) : 'Missing';
    const a = trial[at-1], b = trial[at], known = Number.isFinite(a) && Number.isFinite(b), same = known && readsSame(a,b);
    // Rounding should not make a change look equal.
    const exact = known && !same && read(at-1) === read(at);
    const move = !at ? read(at) + ', no earlier step' : (exact ? a + '→' + b : read(at-1) + '→' + read(at)) +
      (!known ? '' : same ? ' no change' : b > a ? ' up' : ' down');
    const text = ['Step ' + at + ': ' + move];
    if (!duration) return text.concat('Not paused, same as Tried').join(' · ');
    const end = origin + duration;
    if (zero == null) text.push(incomplete ? 'Zero unknown, readings missing during pause' : 'No zero during pause');
    else {
      text.push((incomplete ? 'First recorded zero at ' : 'First zero at ') + zero);
      text.push(refill != null ? 'First positive after pause at ' + refill : end >= steps ? 'No steps after pause' :
        firstMissing(trial, end + 1, steps) <= steps ? 'Positive after pause unknown, readings missing' :
        'No positive after pause through ' + steps);
      if (incomplete) text.push('Readings missing during pause');
    }
    return text.join(' · ');
  }

  drawPause() {
    const state = this.pause;
    this.drawPauseJoin();
    if (state.joined) return state.parts.forEach(part => {
      this.drawRetune(part);
      this.drawSlide(part);
      this.drawDelivery(part);
    });
    const { duration, error } = state, part = state.parts[state.side], { origin, at, result, inputs, index } = part;
    const { baseline, trial, steps, listener } = state.pair[state.side], get = key => this.el(key);
    const read = v => Number.isFinite(v) ? fmtStat(v) : 'Missing';
    const name = inputs[index].name, next = get('pause-next'), length = get('pause-duration'), step = get('pause-step');
    get('pause-panel').setAttribute('aria-label', 'Pause input preview, ' + name);
    get('pause-wire').textContent = name;
    next.hidden = inputs.length < 2;
    if (!next.hidden) {
      next.textContent = 'Input ' + (index+1) + '/' + inputs.length + ' ›';
      next.title = 'Show ' + inputs[(index+1) % inputs.length].name;
      next.setAttribute('aria-label', next.textContent + ' · ' + next.title);
    }
    const span = (origin+1) + (duration > 1 ? '–' + (origin+duration) : '');
    length.value = duration;
    length.setAttribute('aria-valuetext', duration + (duration === 1 ? ' step' : ' steps') + (duration ? ', ' + span.replace('–',' to ') : '') + ', ' + name);
    get('pause-length').textContent = duration ? duration + ' · ' + span : '0 steps';
    step.value = at;
    step.setAttribute('aria-valuetext', listener.label + ', step ' + at + ' of ' + steps);
    get('pause-tick').textContent = at + '/' + steps;
    get('pause-model').textContent = read(baseline[at]);
    get('pause-tried').textContent = read(trial[at]);
    get('pause-paused').textContent = result ? read(result.trial[at]) : '—';
    get('pause-paused').parentElement.hidden = !duration;
    const text = error || (result ? ComparisonView.pauseText(result, at, origin, steps) : '');
    if (get('pause-status').textContent !== text) get('pause-status').textContent = text;
    this.drawPausePlot(part);
  }

  // The toggle and what it would add. Joined: the strip over both sides.
  drawPauseJoin() {
    const { joined, duration, error, side, parts, pair, session } = this.pause, get = key => this.el(key);
    const join = get('pause-join'), note = get('pause-join-note'), other = parts[1-side];
    const names = [0,1].map(i => session.source(i).name), name = names[1-side];
    const reason = joined ? '' : this.pauseJoinReason(), input = other.inputs[other.index]?.name;
    // Leaving goes back to the entry step, where a longer pause may not fit.
    const stay = joined ? this.entryReason(side) : '', leave = get('pause-leave-note');
    leave.hidden = !stay;
    leave.textContent = stay && 'Cannot leave ' + name + ': ' + stay;
    join.textContent = (joined ? 'Joined ' : 'Join ') + name;
    join.title = stay ? leave.textContent : joined ? 'Press to leave ' + name + '. The pause on ' + names[side] + ' stays' :
      reason ? 'Cannot join ' + name : 'Pause ' + input + ' for as long, from its own step';
    join.setAttribute('aria-pressed', String(joined));
    join.setAttribute('aria-disabled', String(!!(reason || stay)));
    note.toggleAttribute('data-blocked', !!reason);
    if (!joined) {
      note.textContent = reason ? 'Cannot join ' + name + ': ' + reason :
        'Join adds ' + name + ': ' + input + ', after step ' + other.origin;
      return;
    }
    get('pause-paused').parentElement.hidden = false; // Both sides read a paused amount, also at 0 steps.
    const left = parts.map((part,i) => pair[i].steps - part.origin), max = Math.min(...left), short = left.indexOf(max);
    note.textContent = 'Up to ' + max + (max === 1 ? ' step' : ' steps') + (left[0] === left[1] ? ' on both sides' :
      ', all that ' + names[short] + ' has left (' + names[1-short] + ' has ' + left[1-short] + ')');
    const length = get('pause-duration'), steps = duration + (duration === 1 ? ' step' : ' steps');
    length.max = max; // Follows both origins.
    length.value = duration;
    length.setAttribute('aria-valuetext', steps + ' on both sides');
    get('pause-length').textContent = steps;
    get('pause-panel').setAttribute('aria-label', 'Joined pause input preview');
    const waiting = parts.filter(part => !part.result);
    const text = error || (waiting.length ? 'Measuring ' + (waiting.length > 1 ? 'both' : names[waiting[0].side]) + '…' :
      duration ? 'Both measured with ' + steps + ' paused' : 'Neither side is paused');
    if (get('pause-status').textContent !== text) get('pause-status').textContent = text;
    // On a phone the strip is sticky. Focus and scrolling stop below it.
    this.root.style.setProperty('--pause-strip', get('pause-panel').offsetHeight + 'px');
  }

  // One joined side at its own step: what left the stock, Tried → paused, and
  // the stock itself. Amounts are never set against those of the other side.
  drawDelivery(part) {
    const { pair, duration, error } = this.pause, { side: i, origin, at, result, inputs, index: input } = part;
    const { steps, listener } = pair[i], get = key => this.el(key, this.el('sides').children[i]);
    const cycle = (key, kind, list, index) => {
      const button = get(key);
      button.hidden = list.length < 2;
      if (button.hidden) return;
      button.textContent = kind + ' ' + (index+1) + '/' + list.length + ' ›';
      button.title = 'Show ' + list[(index+1) % list.length].name;
      button.setAttribute('aria-label', button.textContent + ' · ' + button.title);
    };
    get('delivery-input').textContent = inputs[input].name;
    get('delivery-span').textContent = duration ? 'paused ' + (origin+1) + (duration > 1 ? '–' + (origin+duration) : '') :
      'not paused, from step ' + origin;
    cycle('delivery-input-next', 'Input', inputs, input);

    const { outputs, index } = ComparisonView.outputOf(part), output = outputs[index];
    cycle('delivery-wire', 'Output', outputs, index);
    const nearby = get('nearby'), blocked = this.nearReason(part);
    nearby.title = blocked || 'Compare ' + output.name + ' for pause starts up to 4 steps before and after ' + origin;
    nearby.setAttribute('aria-label', 'Nearby · ' + nearby.title);
    nearby.setAttribute('aria-disabled', String(!!blocked));
    const flow = result && output ? pauseDelivery(output, origin, at, steps) : null;
    const out = get('delivery'), wire = document.createElement('b');
    wire.textContent = output?.name ?? 'Output';
    // Lines break between phrases, not inside one.
    const phrase = (...content) => {
      const el = document.createElement('span');
      el.className = 'dia-phrase';
      el.append(...content);
      return el;
    };
    const amounts = (a, b) => {
      const known = Number.isFinite(a) && Number.isFinite(b);
      // Rounding should not make a change look equal.
      const exact = known && !readsSame(a,b) && fmtStat(a) === fmtStat(b);
      const part = (v, line) => {
        const el = document.createElement('b');
        el.dataset.line = line;
        el.textContent = !Number.isFinite(v) ? 'Missing' : exact ? v : fmtStat(v);
        return el;
      };
      return [part(a,'tried'), ' → ', part(b,'paused')];
    };
    if (!result) out.replaceChildren(wire, error ? ' · Not measured' : ' · Measuring…');
    else if (!output) out.replaceChildren('No outgoing resource wire from ' + listener.label);
    else {
      const note = ComparisonView.deliveryNote(output, flow, origin, steps, duration);
      // The two words have the colors of the lines: a key where the strip has no room for one.
      const word = (text, line) => {
        const el = document.createElement('span');
        el.dataset.line = line;
        el.textContent = text;
        return el;
      };
      out.replaceChildren(wire, ' · ', phrase(word('Tried', 'tried'), ' → ', word('paused', 'paused'), ' at ' + at + ': ',
        ...(at ? amounts(flow.tried, flow.paused) : ['no transfers yet'])), ' · ', phrase('Total since ' + origin + ': ',
        ...(at < origin ? ['not started'] : amounts(flow.triedTotal, flow.pausedTotal))), ...(note ? [' · ', phrase(note)] : []));
    }

    const step = get('delivery-step');
    step.max = steps;
    step.value = at;
    step.setAttribute('aria-valuetext', listener.label + ', step ' + at + ' of ' + steps + ', ' + out.textContent);
    get('delivery-tick').textContent = at + '/' + steps;

    if (part.back === at) part.back = null;
    const jump = get('delivery-jump'), label = (text, title, to = null) => {
      jump.textContent = text;
      jump.title = title;
      jump.dataset.step = to ?? '';
      jump.setAttribute('aria-label', text + ' · ' + title);
      jump.setAttribute('aria-disabled', String(to == null));
    };
    if (part.back != null) label('Back to ' + part.back, 'Return to the step before the jump', part.back);
    else if (!flow) label('Next change', result ? 'No output to follow' : 'Not measured');
    else if (flow.next != null) label('Next change ' + flow.next,
      (flow.incomplete ? 'Next recorded' : 'Next') + ' step where this output differs from Tried', flow.next);
    else if (flow.first != null && flow.first !== at) label('First change ' + flow.first,
      (flow.incomplete ? 'No later difference recorded' : 'No later difference') + '. Go to the first one', flow.first);
    else if (flow.incomplete) label('Change unknown', 'Some transfers are missing');
    else label(flow.first == null ? 'No change' : 'No later change', 'This output is the same as in Tried through step ' + steps +
      (flow.first == null ? '' : ' after this step'));

    const stock = document.createElement('b');
    stock.textContent = listener.label;
    get('delivery-stock').replaceChildren(...(result ? [stock, ...ComparisonView.pauseText(result, at, origin, steps)
      .split(' · ').flatMap(text => [' · ', phrase(text)])] : []));
    this.drawPausePlot(part);
    this.drawDeliveryMarks(part, output);
  }

  // Every step left in the run where the chosen output differs, along the
  // bottom of the plot. Equal totals can hide them. Not measured is no match.
  drawDeliveryMarks(part, output) {
    const { pair, error } = this.pause, { side: i, origin, result } = part, { steps } = pair[i];
    const side = this.el('sides').children[i], count = this.el('delivery-count', side), strip = document.createElement('div');
    const marks = result && output ? pauseDeliveryMarks(output, origin, steps) : null;
    strip.className = 'dia-marks';
    strip.dataset.dia = 'delivery-marks';
    strip.setAttribute('role', 'img');
    let text, detail, state = 'pending';
    if (!marks) text = detail = result ? 'No output' : error ? 'Not measured' : 'Measuring…';
    else {
      const { changed, missing } = marks, n = changed.length, m = missing.length;
      const path = (name, list, top) => list.length ? '<path class="' + name + '" vector-effect="non-scaling-stroke" d="' +
        list.map(t => 'M' + (300*t/steps) + ' ' + top + 'V12').join('') + '"/>' : '';
      strip.dataset.changed = n;
      strip.dataset.missing = m;
      strip.innerHTML = '<svg viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true" fill="none">' +
        path('dia-mark-missing', missing, 7) + path('dia-mark-changed', changed, 1) + '</svg>';
      state = n ? 'changed' : m ? 'unknown' : 'same';
      text = (!n && m ? 'Output unknown' : 'Output Δ: ' + n + (n === 1 ? ' step' : ' steps')) + (m ? ' · ' + m + ' missing' : '');
      detail = text + ' · ' + output.name + ', Tried against paused, ' +
        (origin + 1 < steps ? 'steps ' + (origin+1) + ' to ' : 'step ') + steps;
    }
    strip.setAttribute('aria-label', 'Delivery differences: ' + detail);
    count.dataset.state = state;
    count.textContent = text;
    count.title = detail;
    count.setAttribute('aria-label', detail);
    this.el('plot', side).append(strip);
  }

  // A missing transfer is neither idle nor a match.
  static deliveryNote({ tried, paused }, { first, incomplete }, origin, steps, duration) {
    if (incomplete) return first == null ? 'Some transfers missing, match unknown' : 'Some transfers missing';
    let idle = true;
    for (let t = origin + 1; t <= steps && idle; t++) idle = readsSame(tried[t], 0) && readsSame(paused[t], 0);
    return idle ? 'No flow through ' + steps : duration && first == null ? 'No change through ' + steps : '';
  }

  drawPausePlot(part) {
    const { duration, pair } = this.pause, { origin, at, result } = part, { baseline, steps } = pair[part.side];
    // Until a temporary setting is measured there is no Tried line to show for it.
    const trial = part.value === undefined ? pair[part.side].trial : result?.triedTrial ?? [];
    // The scale only grows, so it is steady while the duration or the setting
    // turns. A temporary setting has its own, so the entry scale comes back.
    const scale = part.tuned ?? part;
    if (result) for (const series of [trial, result.trial]) for (const v of series) if (Number.isFinite(v)) {
      scale.lo = Math.min(scale.lo, v);
      scale.hi = Math.max(scale.hi, v);
    }
    const { lo, hi } = scale, x = t => 300*t/steps, y = v => hi === lo ? 50 : 94-88*(v-lo)/(hi-lo);
    const points = values => values.map((v,t) => x(t) + ',' + y(v)).join(' ');
    // Up to the origin it is Tried. A missing sample leaves a gap.
    let line = '', joined = false;
    if (result?.duration) for (let t = origin; t <= steps; t++) {
      const v = result.trial[t], known = Number.isFinite(v);
      if (known) line += (joined ? 'L' : 'M') + x(t) + ' ' + y(v);
      joined = known;
    }
    const plot = this.el('plot', this.el('sides').children[part.side]);
    delete plot.dataset.follow;
    plot.innerHTML = '<svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true" fill="none">' +
      (duration ? '<rect class="dia-paused-span" x="' + x(origin) + '" y="0" width="' + x(duration) + '" height="100"/>' : '') +
      '<polyline class="mc-band-median" vector-effect="non-scaling-stroke" stroke-width="2" points="' + points(trial) + '"/>' +
      '<polyline class="knob-before" vector-effect="non-scaling-stroke" stroke-width="1.5" points="' + points(baseline) + '"/>' +
      (line ? '<path class="dia-paused-line" vector-effect="non-scaling-stroke" d="' + line + '"/>' : '') +
      '<path class="dia-pause-origin" vector-effect="non-scaling-stroke" d="M' + x(origin) + ' 0V100"/>' +
      '<path stroke="currentColor" vector-effect="non-scaling-stroke" d="M' + x(at) + ' 0V100"/></svg>';
  }

  closePause(focus = false) {
    const state = this.pause;
    if (!state) return;
    this.closeNear();
    this.pause = this.drag = null; // Also makes a run in progress stale.
    const sides = [...this.el('sides').children], side = sides[state.side], panel = this.el('pause-panel');
    panel.hidden = true;
    panel.setAttribute('aria-busy', 'false');
    this.el('pause-status').textContent = '';
    this.el('sides').before(panel); // A new pair replaces the sides.
    delete this.root.dataset.pause;
    this.root.querySelector('.dia-kept').inert = false;
    for (const x of sides) {
      delete x.dataset.pausing;
      x.inert = false;
      for (const key of ['delivery-panel', 'retune-row', 'slide-rail']) this.el(key, x).hidden = true;
      for (const part of x.querySelectorAll('.dia-name, .dia-picks')) part.inert = false;
    }
    this.resized();
    if (this.session?.current) this.paint(this.session.current);
    if (focus) this.el('pause-input', side).focus();
  }

  // A low dock is raised by the style sheet while the steps are lined up or an input is paused.
  resized() {
    if (!this.app._wide) return;
    this.app.renderer._rect = null;
    this.app._minimap?.update();
  }

  place() {
    this.releaseHold();
    const target = document.querySelector(this.app._wide ? '.dock-tabs' : '#knob-actions');
    if (this.open.parentElement !== target) {
      if (this.app._wide) target.querySelector('[data-tab=mixer]').after(this.open);
      else target.prepend(this.open);
    }
    if (!this.root.hidden && this.app._wide) this.app._dockTab('diagrams');
  }

  title() { this.root.querySelector('h2').focus(); }

  hide() {
    this.timing = [];
    this.drag = null;
    this.stopChoosing();
    const wasOpen = !this.root.hidden;
    this.root.hidden = true;
    this.open.setAttribute('aria-expanded', 'false');
    if (this.app._tab === 'diagrams') {
      const back = this.app._tabBefore;
      this.app._dockTab(this.app._wide ? 'mixer' : null);
      this.app._tabBefore = back;
    }
    if (this.session?.current) this.session.current.forEach((x,i) => this.drawTiming(i,x));
    if (wasOpen) this.open.focus();
  }

  refreshEntries(entries) {
    if (this.root.hidden || this.root.dataset.view !== 'choose') return;
    this.entries = entries;
    this.el('library-find').oninput?.();
  }

  library() {
    this.stopChoosing();
    const get = k => this.el(k), find = get('library-find');
    this.root.dataset.view = 'choose';
    get('chooser-error').hidden = true;
    get('back').hidden = get('chooser-note').hidden = !this.session;
    find.value = '';
    find.oninput = () => {
      const list = get('entries'), entries = this.entries;
      get('no-library').hidden = !!entries.length;
      list.replaceChildren();
      for (const entry of entries) {
        if (!String(entry.name).toLowerCase().includes(find.value.trim().toLowerCase())) continue;
        const li = this.clone('entry'), b = li.firstElementChild;
        b.querySelector('b').textContent = entry.name;
        b.querySelector('small').textContent = entry.date || '';
        if (entry.thumb?.startsWith('data:image/')) {
          const img = new Image(); img.alt = ''; img.src = entry.thumb;
          b.querySelector('.lib-thumb').append(img);
        }
        b.onclick = () => this.choose(entry);
        list.append(li);
      }
      get('no-match').hidden = !entries.length || !!list.childElementCount;
    };
    this.refreshEntries(this.app._getLibrary());
    find.focus();
  }

  start() {
    this.root.dataset.view = 'pair';
    this.visibleSource = this.session.source(1);
    this.el('sides').replaceChildren(...[0,1].map(i => this.side(i)));
    this.title();
  }

  side(i) {
    const side = this.clone('side'), get = k => this.el(k,side), source = this.session.source(i);
    side.dataset.side = i;
    side.setAttribute('aria-label', source.name);
    get('name').textContent = source.name;
    get('origin').textContent = i ? 'Library · frozen at reset' : 'Frozen at reset';
    get('trial').onclick = () => {
      if (!this.offer || this.session.busy) return;
      this.draft[0] = { ...this.offer };
      get('value').focus();
      this.preview(this.offer);
    };
    get('change').hidden = !i;
    get('change').onclick = () => this.library();
    const turn = v => {
      const x = this.draft[i], c = x.control;
      if (!Number.isFinite(v) || v < c.min || v > c.max) {
        get('value').value = x.value;
        return this.status('Range: ' + c.min + ' to ' + c.max);
      }
      x.value = v;
      get('range').value = get('value').value = v;
      this.preview();
    };
    get('range').oninput = e => turn(e.target.valueAsNumber);
    get('value').onchange = e => turn(e.target.valueAsNumber);
    get('base').onclick = () => turn(this.draft[i].control.value);
    const step = get('step'), plot = get('plot');
    get('pause-input').onclick = () => this.openPause(i);
    const scrub = t => {
      if (this.pause) return this.inspectPause(i, t);
      if (this.draft[i].at === t) return;
      if (this.session.busy) {
        this.draft[i].at = t;
        return this.preview();
      }
      this.show(this.session.scrub(i, t), i);
    };
    this.bindTiming(side, i, scrub);
    this.bindMovement(side, i, scrub);
    this.bindDelivery(side, i);
    step.oninput = e => scrub(e.target.valueAsNumber);
    step.title = 'Arrow keys: one step · Shift + Left or Right: previous or next split or return';
    step.setAttribute('aria-keyshortcuts', 'Shift+ArrowLeft Shift+ArrowRight');
    step.onkeydown = e => {
      if (!e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      if (this.session.busy) return;
      const { events, at } = this.session.current[i];
      const event = e.key === 'ArrowLeft'
        ? events.findLast(x => x.first < at) || events.at(-1)
        : events.find(x => x.first > at) || events[0];
      if (event) scrub(event.first);
    };
    get('first').onclick = () => {
      if (!this.session.busy) scrub(Number(get('first').dataset.step));
    };
    const visit = t => {
      if (this.session.busy || this.overlay?.side !== i || this.holding) return;
      const at = this.session.current[i].at;
      if (at === t) return;
      this.overlay.origin ??= at;
      scrub(t);
    };
    get('meet').onclick = () => visit(Number(get('meet').dataset.step));
    get('kept-jump').onclick = () => {
      const overlay = this.overlay;
      if (this.session.busy || overlay?.side !== i) return;
      const at = this.session.current[i].at;
      if (overlay.origin != null) {
        const origin = overlay.origin;
        delete overlay.origin;
        scrub(origin);
      } else if (overlay.first != null && at !== overlay.first) {
        overlay.origin = at;
        scrub(overlay.first);
      }
    };
    get('kept-close').onclick = () => {
      this.overlay = null;
      this.show(this.session.current);
      step.focus({preventScroll:true});
    };
    const move = e => {
      if (this.drag?.id !== e.pointerId || this.drag.plot !== plot) return;
      const r = plot.getBoundingClientRect();
      scrub(Math.round(this.draft[i].steps * Math.min(1, Math.max(0, (e.clientX-r.left)/r.width))));
    };
    plot.onpointerdown = e => {
      if (e.button !== 0 || this.drag || this.session.busy) return;
      e.preventDefault();
      (this.pause?.joined ? get('delivery-step') : this.pause ? this.el('pause-step') : step).focus({ preventScroll: true });
      if (e.target.closest('.dia-meetings') && !e.target.hasAttribute('data-gap')) {
        const rect = plot.getBoundingClientRect(), t = (e.clientX-rect.left)*this.draft[i].steps/rect.width;
        const distance = m => Math.max(m.start-t,t-m.end,0);
        const near = this.overlay.scan.meetings.matches.reduce((best,m) =>
          !best || distance(m)<distance(best) ? m : best, null);
        if (near && distance(near)*rect.width/this.draft[i].steps <= 9) return visit(near.start);
      }
      const at = (this.pausePart(i) || this.draft[i]).at, id = e.pointerId;
      this.drag = { id, plot, cancel: () => {
        this.drag = null;
        if (plot.hasPointerCapture(id)) plot.releasePointerCapture(id);
        scrub(at);
      }};
      plot.setPointerCapture(id);
      move(e);
    };
    plot.onpointermove = move;
    plot.onpointerup = e => {
      if (this.drag?.id === e.pointerId && this.drag.plot === plot) this.drag = null;
    };
    plot.onpointercancel = plot.onlostpointercapture = e => {
      if (this.drag?.id === e.pointerId && this.drag.plot === plot) this.drag.cancel();
    };
    get('listen-back').onclick = () => this.backToReading();
    const buttons = side.querySelectorAll('[data-pick]');
    for (const b of buttons) b.onclick = () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      const kind = b.dataset.pick, setting = kind === 'setting', find = get('find');
      const close = () => {
        delete side.dataset.picking;
        this.el('shared').disabled = this.el('lineup').disabled = !!this.root.querySelector('[data-picking]');
        buttons.forEach(x => x.setAttribute('aria-expanded','false'));
        b.focus();
      };
      if (side.dataset.picking === kind) return close();
      side.dataset.picking = kind;
      this.el('shared').disabled = this.el('lineup').disabled = true;
      buttons.forEach(x => x.setAttribute('aria-expanded', String(x === b)));
      find.value = '';
      find.placeholder = setting ? 'Find a setting' : 'Find a reading';
      find.setAttribute('aria-label',find.placeholder);
      find.oninput = () => {
        const list = get('choices');
        list.replaceChildren();
        const scan = !setting && this.overlay?.side === i && this.overlay.scan;
        const at = this.session.current[i].at;
        let choices = setting ? source.controls : source.listeners;
        if (scan?.rows) {
          // Sort on opening or filtering only. Don't move a focused choice.
          const order = {now:0, earlier:1, same:2, partial:3, missing:4};
          const rank = c => order[ComparisonSession.readingState(scan.rows.get(c),at)];
          choices = [...choices].sort((a,b)=>rank(a)-rank(b));
        }
        for (const c of choices) {
          if (!((c.owner || '') + ' ' + c.label).toLowerCase().includes(find.value.trim().toLowerCase())) continue;
          const li = this.clone('choice'), choose = li.firstElementChild;
          choose.querySelector('span').textContent = setting ? c.owner : c.label;
          choose.querySelector('b').textContent = setting ? c.label : '';
          choose.querySelector('small').textContent = setting ? c.value : '';
          if (!setting) this.choiceListeners.set(choose,c);
          choose.setAttribute('aria-pressed',String(c === this.draft[i][setting ? 'control' : 'listener']));
          choose.onclick = () => {
            if (c === this.draft[i][setting ? 'control' : 'listener']) return close();
            if (!setting && this.overlay?.side === i && !this.session.busy) {
              close();
              return this.listenBoth(c);
            }
            if (setting) Object.assign(this.draft[i], {control:c, value:c.value});
            else this.draft[i].listener = c;
            close();
            this.preview();
          };
          list.append(li);
        }
        get('no-choice').hidden = !!list.childElementCount;
        if (!setting) this.drawNotice(side, this.overlay?.side === i ? this.overlay : null, at);
      };
      find.oninput();
      find.focus();
    };
    return side;
  }

  bindTiming(side, i, scrub) {
    const get = key => this.el(key,side);
    const exit = () => {
      const nav = this.timing[i];
      if (!nav || this.session.busy) return;
      this.timing[i] = null;
      if (nav.origin != null) scrub(nav.origin);
      this.drawTiming(i, this.session.current[i]);
      get(nav.key).parentElement.focus({ preventScroll: true });
    };
    for (const key of ['model','tried']) get(key).parentElement.onclick = () => {
      if (this.session.busy) return;
      if (this.timing[i]?.key === key) return exit();
      const reading = this.session.current[i];
      this.timing[i] = { key, reading, origin: this.timing[i]?.origin };
      this.drawTiming(i, reading);
    };
    for (const key of ['prev-change','next-change']) get(key).onclick = () => {
      const nav = this.timing[i], button = get(key);
      if (!nav || this.session.busy || button.getAttribute('aria-disabled') === 'true') return;
      nav.origin ??= this.session.current[i].at;
      scrub(Number(button.dataset.step));
    };
    get('return-step').onclick = exit;
    side.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !this.timing[i] || this.drag || this.session.busy ||
          !e.target.closest('.dia-scrub,[data-trace]')) return;
      e.preventDefault();
      e.stopPropagation();
      exit();
    });
  }

  // The chosen wire and its way back live on the overlay, so replacing the
  // overlay drops both. The buttons stay outside the readout they act on.
  bindMovement(side, i, scrub) {
    const actions = document.createElement('div');
    actions.className = 'dia-movement-actions';
    actions.dataset.dia = 'movement-actions';
    actions.setAttribute('role','group');
    actions.setAttribute('aria-label','Changed wires');
    actions.hidden = true;
    const button = (key, act) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.dataset.dia = key;
      b.onclick = () => {
        const overlay = this.overlay;
        if (this.session.busy || this.holding || overlay?.side !== i || b.getAttribute('aria-disabled') === 'true') return;
        act(overlay, this.session.current[i].at);
        const {at} = this.session.current[i], {changes,index} = ComparisonView.movementAt(overlay,at);
        const shown = changes[index];
        if (shown) this.app._announce('Step ' + at + ' · ' + shown.wire.name + ': #' + overlay.n + ' ' + shown.kept + ' / Tried ' + shown.tried);
      };
      actions.append(b);
    };
    button('wire-next', (overlay,at) => {
      const {changes,index} = ComparisonView.movementAt(overlay,at);
      overlay.wire = changes[(index+1) % changes.length].wire.id;
      this.drawMovement(side,overlay,at);
    });
    button('wire-jump', (overlay,at) => {
      const back = overlay.wireBack;
      if (back) {
        delete overlay.wireBack;
        overlay.wire = back.wire;
        return scrub(back.at);
      }
      const {changes,index} = ComparisonView.movementAt(overlay,at), {id} = changes[index].wire;
      overlay.wire = id;
      overlay.wireBack = { at, wire:id };
      scrub(overlay.scan.wireSplits.get(id));
    });
    this.el('movement',side).after(actions);
  }

  // The chosen wire where it differs at this step, else the first in diagram order.
  static movementAt(overlay, at) {
    const changes = overlay?.scan?.movement?.[at] || [];
    return { changes, index: Math.max(0, changes.findIndex(x => x.wire.id === overlay.wire)) };
  }

  drawMovementActions(side, overlay, at) {
    const next = this.el('wire-next',side), jump = this.el('wire-jump',side);
    const {changes,index} = ComparisonView.movementAt(overlay,at);
    if (overlay?.wireBack?.at === at) delete overlay.wireBack;
    const back = overlay?.scan?.movement && overlay.wireBack;
    this.el('movement-actions',side).hidden = !changes.length && !back;
    next.hidden = changes.length < 2;
    jump.hidden = !changes.length && !back;
    const label = (button, text, title, off) => {
      button.textContent = text;
      button.title = title;
      button.setAttribute('aria-label', text + ' · ' + title);
      button.setAttribute('aria-disabled', String(off || this.session.busy));
    };
    if (!next.hidden) label(next, 'Wire ' + (index+1) + '/' + changes.length + ' ›',
      'Show ' + changes[(index+1) % changes.length].wire.name, false);
    if (back) label(jump, 'Back to ' + back.at, 'Return to the step before the wire jump', false);
    else if (changes.length) {
      const {id,name} = changes[index].wire, first = overlay.scan.wireSplits.get(id);
      label(jump, 'First split ' + first, 'First measured difference on ' + name, first === at);
    }
  }

  drawTiming(i, reading) {
    const side = this.el('sides').children[i], get = key => this.el(key,side);
    const { baseline, trial, at, steps } = reading;
    this.drawMeetings(i,reading);
    const pause = get('pause-input');
    pause.disabled = this.session.busy || at >= steps;
    pause.title = at >= steps ? 'Move to an earlier step to pause an input' : 'Preview no request on one input after step ' + at;
    let nav = this.timing[i];
    if (this.previewing || this.session.busy) nav = null;
    else if (nav && (nav.reading.baseline !== baseline || nav.reading.trial !== trial ||
        nav.reading.control !== reading.control || nav.reading.listener !== reading.listener))
      nav = this.timing[i] = null;
    get('hop').hidden = !nav;
    get('tick').hidden = !!nav;
    for (const key of ['model','tried']) {
      const button = get(key).parentElement;
      button.setAttribute('aria-pressed', String(nav?.key === key));
      button.disabled = this.session.busy;
    }
    const plot = get('plot'), ticks = plot.querySelector('.dia-ticks');
    if (!nav) {
      delete plot.dataset.follow;
      ticks?.remove();
      return;
    }
    const series = nav.key === 'model' ? baseline : trial;
    if (!ticks || plot.dataset.follow !== nav.key) {
      const changes = traceChanges(series);
      plot.dataset.follow = nav.key;
      ticks?.remove();
      const marks = document.createElementNS('http://www.w3.org/2000/svg','path');
      marks.setAttribute('class','dia-ticks');
      marks.setAttribute('vector-effect','non-scaling-stroke');
      marks.setAttribute('d', changes.map(t => 'M' + (300*t/steps) + ' 0v7').join(''));
      plot.querySelector('svg').append(marks);
    }
    const { prev, next, label } = traceInterval(series,at);
    for (const [key,t] of [['prev-change',prev],['next-change',next]]) {
      const button = get(key);
      button.setAttribute('aria-disabled', String(t == null));
      button.dataset.step = t ?? '';
      button.title = t == null ? 'No further change' : 'Go to step ' + t;
    }
    get('since').textContent = label;
    get('return-step').textContent = nav.origin == null ? 'Done' : 'Back ' + nav.origin;
  }

  busy(on) {
    this.root.setAttribute('aria-busy',String(on));
    this.el('cancel').hidden = !on;
    this.el('keep').disabled = on || !this.session.current;
    this.el('undo').disabled = !this.session.canUndo;
    // Disabling the focused jump button would drop keyboard focus on every step.
    for (const b of this.root.querySelectorAll('[data-dia=first]')) b.setAttribute('aria-disabled', String(on));
    for (const b of this.root.querySelectorAll('[data-dia=change], [data-dia=trial], [data-dia=listen-back], [data-overlay]')) b.disabled = on;
    for (const pick of this.root.querySelectorAll('[data-pick=listener]')) {
      // Keep focus on the picker but don't let a second click silently
      // degrade a pending two-trial switch into a single-trial preview.
      pick.setAttribute('aria-disabled', String(on && pick.hasAttribute('data-both')));
    }
    for (const key of ['link', 'hold', 'unlink']) this.el(key).disabled = on;
    this.el('shared').setAttribute('aria-disabled', String(on)); // Keeps focus after Try both.
    this.el('lineup').setAttribute('aria-disabled', String(on));
    if (!on && this.session.current) this.updateLink(this.session.current);
    this.session.current?.forEach((reading,i) => this.drawTiming(i,reading));
    if (on) this.status('Measuring…');
  }

  status(message) {
    const out = this.el(this.root.dataset.view === 'choose' ? 'chooser-error' : 'status');
    out.hidden = false;
    out.textContent = message;
  }

  updateLink(pair) {
    const link = this.el('link'), hold = this.el('hold');
    this.el('shared').hidden = !this.session.commonRates().length;
    this.el('shared').disabled = this.el('lineup').disabled = !!this.root.querySelector('[data-picking]');
    link.hidden = !!pair.link;
    link.disabled = this.session.busy || pair.some(x => x.value === x.control.value);
    hold.hidden = this.el('unlink').hidden = !pair.link;
    if (!pair.link) return;
    const models = this.session.atLinkedValues();
    const values = pair.link.map(x => x.value).join(' | ');
    const label = models ? 'Hold models' : 'Hold ' + values;
    this.el('hold-label').textContent = label;
    hold.title = label + ' · Linked values: ' + values + '. Release to return';
    hold.setAttribute('aria-label', hold.title);
  }

  // Listener objects belong to a single frozen revision and measure. Compare
  // one local trial only; the other experiment must stay fixed, not its cursor.
  static overlaySide(pair, stop) {
    let side = null;
    for (const [i, x] of pair.entries()) {
      const y = stop[i];
      if (x.listener !== y.listener || x.steps !== y.steps) return null;
      if (x.control !== y.control || x.value !== y.value) {
        if (side !== null || x.value === x.control.value || y.value === y.control.value) return null;
        side = i;
      }
    }
    return side;
  }

  static overlayDifference(a, b) {
    const end = Math.min(a.length,b.length);
    for (let t=0; t<end; t++) {
      if (!Number.isFinite(a[t]) || !Number.isFinite(b[t])) return { last: t-1 };
      if (!readsSame(a[t],b[t])) return { first: t };
    }
    return { last: end-1 };
  }

  scanReadings(overlay, pair) {
    const {side, kept} = overlay, local = pair[side];
    const scan = { kept, local };
    // Coalesce rapid turns. Scrubs only read the active map; no stop owns it.
    setTimeout(async () => {
      const stale = () => this.overlay?.scan !== scan;
      if (stale()) return;
      try {
        const result = await this.session.overlayReadings(side, kept, stale);
        if (!result || stale()) return;
        scan.rows = result.rows;
        scan.movement = result.movement;
        scan.wireSplits = result.wireSplits;
        scan.meetings = ComparisonSession.meetings(scan.rows,local.steps);
      } catch {
        scan.failed = true;
      }
      if (!stale() && !this.previewing) {
        const reading = this.session.current[side];
        this.drawNotice(this.el('sides').children[side], this.overlay, reading.at);
        this.drawMeetings(side,reading);
      }
    },80);
    return scan;
  }

  drawMovement(side,overlay,at) {
    const out = this.el('movement',side), step = this.el('step',side);
    const movement = overlay?.scan?.movement;
    out.hidden = !movement;
    this.drawMovementActions(side,overlay,at);
    if (!movement) {
      step.removeAttribute('aria-describedby');
      return;
    }
    out.id = 'dia-movement-' + side.dataset.side;
    step.setAttribute('aria-describedby',out.id);
    const changes = movement[at], {index} = ComparisonView.movementAt(overlay,at);
    if (!changes?.length) {
      out.textContent = !at ? 'Reset · no transfers yet' : !changes ? 'Flow not measured' : 'Wire amounts match';
      out.title = out.textContent;
      out.removeAttribute('aria-label');
      return;
    }
    const {wire,kept,tried} = changes[index];
    const label = document.createElement('span'), a = document.createElement('b'), b = document.createElement('strong');
    label.textContent = wire.name;
    // Rounding should not make a differing transfer look equal.
    const rounded = fmtStat(kept) === fmtStat(tried);
    a.textContent = ' #' + overlay.n + ' ' + (rounded ? kept : fmtStat(kept));
    b.textContent = 'Tried ' + (rounded ? tried : fmtStat(tried));
    out.replaceChildren('Moved ',label,a,' / ',b);
    out.title = 'Step ' + at + ' · #' + overlay.n + ' / Tried · ' +
      changes.map(x=>x.wire.name + ': ' + x.kept + ' / ' + x.tried).join('; ');
    out.setAttribute('aria-label',out.title);
  }

  drawMeetings(i, {at,steps}) {
    const side = this.el('sides').children[i], button = this.el('meet',side);
    const overlay = !this.previewing && this.overlay?.side === i ? this.overlay : null;
    this.drawMovement(side,overlay,at);
    const intervals = overlay?.scan?.meetings;
    button.hidden = !intervals?.matches.length;
    if (button.hidden) return;
    const {matches,gaps} = intervals, plot = this.el('plot',side);
    const label = m => m.start === m.end ? String(m.start) : m.start + '–' + m.end;
    let rail = plot.querySelector('.dia-meetings');
    if (!rail) {
      rail = document.createElement('div');
      rail.className = 'dia-meetings';
      rail.setAttribute('aria-hidden','true');
      const mark = (m,gap) => {
        const el = document.createElement('i');
        el.toggleAttribute('data-gap',gap);
        el.toggleAttribute('data-single',m.start===m.end);
        el.style.left = 'clamp(0px, calc(' + (100*m.start/steps) + '% - 1px), 100% - 3px)';
        el.style.width = (100*(m.end-m.start)/steps) + '%';
        el.title = (gap ? 'Missing readings: ' : 'All readings match: ') + label(m);
        rail.append(el);
      };
      gaps.forEach(m=>mark(m,true));
      matches.forEach(m=>mark(m,false));
      plot.append(rail);
    }
    rail.style.setProperty('--at','min(' + (100*at/steps) + '%, 100% - 1px)');
    const here = matches.find(m=>m.start<=at && at<=m.end);
    const next = matches.find(m=>m.start>at) || matches[0];
    button.dataset.step = next.start;
    button.toggleAttribute('data-here',!!here);
    const settled = next.start === at;
    button.setAttribute('aria-disabled', String(settled || this.session.busy));
    button.textContent = (settled ? 'Nodes match · ' : 'Nodes match › ') + label(next);
    button.title = (here ? 'All node readings match at ' + label(here) + '. ' : '') +
      (settled ? '' : 'Go to ' + label(next) + ' where all recorded node readings in these trials agree again');
    button.setAttribute('aria-label',button.title);
  }

  drawNotice(side, overlay, at) {
    const badge = this.el('differ-count',side), scan = overlay?.scan;
    badge.hidden = !scan;
    if (scan) {
      let now = 0, earlier = 0, missing = 0;
      if (scan.rows) for (const row of scan.rows.values()) {
        const state = ComparisonSession.readingState(row,at);
        if (state === 'now') now++;
        if (state === 'missing') missing++;
        if (state === 'earlier') earlier++;
      }
      badge.toggleAttribute('data-now', now>0);
      badge.toggleAttribute('data-earlier', !now && earlier>0);
      const label = !now && earlier ? earlier + ' earlier' : now + (now===1 ? ' differs' : ' differ');
      badge.textContent = scan.failed ? '—' : !scan.rows ? '…' :
        missing === scan.rows.size ? '—' : label + (missing ? ' *' : '');
      badge.title = scan.failed ? 'Comparison unavailable' : !scan.rows ? 'Measuring readings' :
        now + (now===1 ? ' differs' : ' differ') + ' now at step ' + at +
        (earlier ? ' · ' + earlier + ' differed earlier' : '') + (missing ? ' · ' + missing + ' not measured' : '');
    }
    if (side.dataset.picking !== 'listener') return;
    this.el('find',side).placeholder = scan ? 'Step ' + at + ' · #' + overlay.n + ' / Tried' : 'Find a reading';
    for (const choice of this.el('choices',side).querySelectorAll('[data-choice]')) {
      const c = this.choiceListeners.get(choice), row = scan?.rows?.get(c);
      const detail = choice.querySelector('small');
      if (!row) {
        detail.textContent = scan?.failed ? 'Unavailable' : scan ? '…' : '';
        delete choice.dataset.difference;
        choice.removeAttribute('aria-label');
        choice.removeAttribute('title');
        continue;
      }
      const state = ComparisonSession.readingState(row,at);
      choice.dataset.difference = state;
      if (state === 'now') {
        const a = document.createElement('strong'), b = document.createElement('em');
        a.textContent = fmtStat(row.a[at]);
        b.textContent = fmtStat(row.b[at]);
        if (a.textContent === b.textContent) {
          detail.textContent = 'Now Δ ' + fmtStat(row.b[at] - row.a[at]);
        } else detail.replaceChildren('Now ',a,' / ',b);
      } else {
        detail.textContent = {earlier:'Earlier · ' + row.first,same:'Same so far',missing:'Not measured',partial:'Same now · gap'}[state];
      }
      const text = state === 'now' ? '#' + overlay.n + ' ' + row.a[at] + ', Tried ' + row.b[at] : detail.textContent;
      choice.title = c.label + ', step ' + at + ', ' + text;
      choice.setAttribute('aria-label',choice.title);
    }
  }

  updateOverlay(pair) {
    let active = this.overlay;
    // Back is a reading change, not an undo of subsequent edits or a recall.
    if (active?.follow) {
      const before = active.follow.reading, now = pair[active.side];
      if (now.control !== before.control || now.value !== before.value ||
          now.listener !== before.listener || pair.link) active = null;
    }
    this.overlay = null;
    this.el('pairs').querySelectorAll('[data-overlay]').forEach((button,i) => {
      const stop = this.stops[i], follow = active?.stop === stop ? active.follow : null;
      const reference = follow ? stop.map((x,j) => j === active.side ? follow.kept : x) : stop;
      const side = ComparisonView.overlaySide(pair, reference);
      button.hidden = side === null;
      button.setAttribute('aria-pressed', String(!button.hidden && active?.stop === stop));
      if (button.hidden) return;
      const selected = active?.stop === stop;
      button.textContent = 'Overlay #' + (i+1);
      const kept = reference[side];
      button.title = 'Overlay #' + (i+1) + ' · ' + kept.control.owner + ' ' + kept.control.label +
        ' ' + kept.value + ' on ' + kept.listener.label;
      button.setAttribute('aria-label',button.title);
      if (selected) this.overlay = { stop, n:i+1, side, kept, follow, origin: active.resumeAt,
        ...ComparisonView.overlayDifference(kept.trial, pair[side].trial) };
    });
    if (this.overlay) {
      const scan = active.scan, {side,kept} = this.overlay;
      const row = scan?.rows?.get(kept.listener);
      const same = (x,y,series) => x.control === y.control && x.value === y.value && x.steps === y.steps &&
        (x.trial === y.trial || (series?.length === y.trial.length && y.trial.every((v,t)=>Object.is(v,series[t]))));
      this.overlay.scan = scan && same(scan.kept, kept, row?.a) && same(scan.local, pair[side], row?.b)
        ? scan : this.scanReadings(this.overlay,pair);
    }
  }

  show(pair, cursorSide = null) {
    this.updateLink(pair);
    this.status('');
    this.draft = pair.map(x => ({...x}));
    const list = this.el('pairs');
    if (cursorSide === null) this.updateOverlay(pair);
    list.querySelectorAll('[data-pair]').forEach((b,i) => {
      const current = this.stops[i] === pair;
      b.setAttribute('aria-current',String(current));
      if (!current) return;
      // Scroll the strip only. Never pull the chart out from under a drag.
      const rect = b.getBoundingClientRect(), bounds = list.getBoundingClientRect();
      if (rect.left < bounds.left || rect.width > bounds.width) list.scrollLeft += rect.left - bounds.left;
      else if (rect.right > bounds.right) list.scrollLeft += rect.right - bounds.right;
    });
    this.paint(pair, cursorSide);
  }

  // Held readings affect only presentation. Keep, recall and the editable draft
  // always refer to the last completed independent comparison.
  paint(pair, cursorSide = null) {
    pair.forEach(({control:c, listener, value, steps, at, baseline, trial, first, events},i) => {
      if (cursorSide !== null && cursorSide !== i) return;
      const side = this.el('sides').children[i], get = k => this.el(k,side);
      if (cursorSide === null) {
        if (!i) {
          const offer = this.offer;
          const available = offer && offer.control === c && offer.listener === listener &&
            offer.steps === steps && value === c.value;
          get('trial').hidden = !available;
          if (available) get('trial').textContent = 'Use Fieldwork trial · ' + offer.value;
          get('trial-note').hidden = offer !== null;
          if (offer === null) get('trial-note').textContent = this.held;
        }
        get('setting-owner').textContent = c.owner;
        get('setting-label').textContent = c.label;
        get('listener-label').textContent = listener.label;
        get('listener-label').title = listener.label;
        get('base').textContent = c.value;
        for (const input of [get('range'),get('value')]) {
          input.min = c.min;
          input.max = c.max;
          input.step = WIRE_KNOBS.includes(c.key) && c.key !== 'interval' ? 'any' : 1;
          input.value = value;
        }
        get('step').max = steps;
        get('pause-input').hidden = !this.session.pauseInputs(i).length;
      }
      get('step').value = at;
      get('tick').textContent = at + '/' + steps;
      const a = baseline[at], b = trial[at], ended = a == null || b == null;
      get('model').textContent = a == null ? 'Ended' : fmtStat(a);
      get('tried').textContent = b == null ? 'Ended' : fmtStat(b);
      get('gap').textContent = ended ? '' : 'Δ ' + fmtStat(readsSame(a,b) ? 0 : b-a);
      get('step').setAttribute('aria-valuetext', listener.label + ', step ' + at + ' of ' + steps +
        ', Model ' + get('model').textContent + ', Tried ' + get('tried').textContent +
        (ended ? '' : ', difference ' + get('gap').textContent.slice(2)));
      const overlay = !this.previewing && this.overlay?.side === i ? this.overlay : null;
      if (cursorSide === null) {
        const pick = side.querySelector('[data-pick=listener]'), back = get('listen-back');
        pick.toggleAttribute('data-both', !!overlay);
        pick.title = overlay ? 'Listen to both trials · ' + listener.label : listener.label;
        pick.querySelector('.sr-only').textContent = overlay ? 'Listen to both trials:' : 'Listen to:';
        back.hidden = !overlay?.follow;
        if (!back.hidden) {
          const label = overlay.stop[i].listener.label;
          const name = document.createElement('b');
          name.textContent = label;
          back.replaceChildren('← ',name);
          back.title = 'Back to ' + label;
          back.setAttribute('aria-label',back.title);
        }
      }
      this.drawNotice(side,overlay,at);
      get('overlay').hidden = !overlay;
      if (overlay) {
        const { n, kept, first, last } = overlay;
        const name = get('kept-name'), action = get('kept-jump');
        name.title = '#' + n + ' ' + kept.control.owner + ' ' + kept.control.label + ' ' + kept.value;
        name.textContent = '#' + n + ' ' + (kept.control.owner === c.owner ? kept.control.label : kept.control.owner) + ' ' + kept.value;
        const sample = v => Number.isFinite(v) ? fmtStat(v) : '—';
        const values = '#' + n + ' ' + sample(kept.trial[at]) + ' · Tried ' + sample(b);
        get('kept-values').textContent = values;
        get('step').setAttribute('aria-valuetext',get('step').getAttribute('aria-valuetext') + ', ' + values);
        if (at === overlay.origin) delete overlay.origin;
        const returning = overlay.origin != null;
        action.disabled = !returning && first == null;
        action.textContent = returning ? 'Back to ' + overlay.origin :
          first != null ? 'Trials split ' + first : last < 0 ? 'No overlap' : 'Match to ' + last;
        action.title = returning ? 'Return to the step before the jump' :
          first != null ? 'First difference between kept and current trials' : 'Only shared recorded steps';
      }
      const jump = get('first'), next = events.find(e => e.first > at) || events[0];
      jump.hidden = !next;
      if (next) {
        const label = next.first === first ? 'First Δ' : next.kind;
        jump.dataset.step = next.first;
        jump.textContent = label + ' ' + next.first;
        jump.title = next.kind === 'Return' ? 'Where the two readings agree again'
          : next.first === first ? 'First step where the readings differ' : 'Where the readings differ again';
        jump.setAttribute('aria-label', jump.textContent + ' · ' + jump.title);
      }
      const last = Math.min(baseline.length,trial.length)-1;
      side.dataset.outcome = ended ? 'ended' : first == null ? 'same' : 'changed';
      get('outcome').textContent = ended ? 'Through ' + last : first != null ? '' :
        last < steps ? 'Match through ' + last : value === c.value ? 'At reset setting' : 'No change';
      const x = 300*at/steps;
      if (cursorSide !== null) {
        this.drawTiming(i, pair[i]);
        get('plot').querySelector('path:not(.dia-ticks)').setAttribute('d', 'M' + x + ' 0V100');
        return;
      }
      // Keep each model's own scale steady across press and release.
      const current = this.session.current;
      // All shared samples use one scale per side, so none is clipped.
      const extent = this.shared?.shown ? this.shared.samples.flatMap(x => x.pair[i].trial) : current.link ? [...current[i].trial, ...current.link[i].trial] : trial;
      const extra = this.overlay?.side === i ? this.overlay.kept.trial : [];
      const lo = Math.min(...baseline,...extent,...extra), hi = Math.max(...baseline,...extent,...extra);
      const points = values => values.map((v,t) => (300*t/steps) + ',' + (hi === lo ? 50 : 94-88*(v-lo)/(hi-lo))).join(' ');
      get('plot').innerHTML = '<svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true" fill="none">' +
        '<polyline class="mc-band-median" vector-effect="non-scaling-stroke" stroke-width="2" points="' + points(trial) + '"/>' +
        '<polyline class="knob-before" vector-effect="non-scaling-stroke" stroke-width="1.5" points="' + points(baseline) + '"/>' +
        (overlay ? '<polyline class="dia-kept-line" vector-effect="non-scaling-stroke" points="' + points(extra) + '"/>' : '') +
        '<path stroke="currentColor" vector-effect="non-scaling-stroke" d="M' + x + ' 0V100"/></svg>';
      this.drawTiming(i, pair[i]);
    });
  }
}
