// The bottom of a wide window: one bar that is always there, and one dock above it with the mixer, the timeline or an
// analysis in it. These are the app's own panels, moved into the dock, so nothing is a second copy of anything.
// Each analysis keeps its result, also while another one is looked at or runs. Going from one to another changes
// neither what is tried, nor the step looked at, nor the replay, nor the canvas.
// The canvas has two sources: the run on screen (Live, or Replay while the timeline is scrubbed) and what is tried
// (Preview). The two buttons at the end of the bar say which, and at what step.

const DOCK = { min: 96, step: 16, canvas: 150, start: { mixer: 208, diagrams: 320, timeline: 290, analysis: 320 } };
const ANALYSES = {
  batch: { name: 'Monte Carlo', label: 'Running…', head: 0 },
  sweep: { name: 'Sweep', label: 'Sweeping…', head: 1 },
  seek: { name: 'Find a setting', label: 'Searching…', head: 2 },
  sensitivity: { name: 'Sensitivity', label: 'Sensitivity: baseline…', head: 3 },
};
// What the exports, menus and marks of a result read.
const RESULT = ['_mcKept', '_mcLast', '_gridLast', '_sweepLast', '_sensLast', '_mcView'];

class AppDock {
  _dockWanted() { try { return localStorage.getItem('sim_dock') !== 'off'; } catch (e) { return true; } }

  // On loading and when the window gets another size.
  _syncDock() {
    const $ = i => document.getElementById(i), on = this._wideFits().matches && this._dockWanted() && !document.body.classList.contains('embed'), modal = $('mc-modal');
    if (on === !!this._docked) return;
    if (!this._dockBound) this._bindDock();
    const focus = modal.contains(document.activeElement) ? document.activeElement : null;
    const open = on ? (!$('mc-overlay').classList.contains('hidden') ? this._pane : this._timelineVisible ? 'timeline' : null) : null, shown = this._tab;
    if (!on) { this._focusDock(false); this._dockTab(null, { keep: true }); if (this._runPane) this._swapPane(this._runPane); }
    this._docked = on;
    if (on) $('tl-ledger').append($('tl-legend'));
    else $('tl-scale').before($('tl-legend'));
    if (!on) this._showSources();
    document.body.classList.toggle('docked', on);
    if (on) { $('mc-overlay').classList.add('hidden'); $('dock-bar').before(modal); modal.setAttribute('role', 'region'); modal.removeAttribute('aria-modal'); modal.hidden = true; }
    else { $('mc-overlay').append(modal); modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.hidden = false; for (const s of modal.querySelectorAll('.mc-section')) s.hidden = false; $('mc-title').replaceChildren(this._faIcon('dice'), ' Monte Carlo batch runs'); this._fillKey = null; if (shown === 'timeline') this._showTimeline(true); this._runShown = false; }
    this.renderer._rect = null;
    if (open) this._dockTab(open);
    this._showDock();
    // Moving the analysis between dock and dialog detaches the focused control.
    // Narrowing closes the dock; leave the keyboard at the route back in.
    if (focus) queueMicrotask(() => {
      if (document.activeElement !== document.body || this._modalOpen()) return;
      const trigger = $('btn-analysis-menu').getClientRects().length ? $('btn-analysis-menu') : $('btn-mobile-menu');
      const next = on ? (focus.getClientRects().length ? focus : $('mc-results')) : trigger;
      (next.getClientRects().length ? next : $('knob-range')).focus({ preventScroll: true });
    });
  }

  // Opens a panel in the dock, or none. `keep`: a replay goes on under another panel, and ends when the timeline is closed.
  _dockTab(tab, { pointer = false, keep = tab !== null } = {}) {
    const $ = i => document.getElementById(i), was = this._tab;
    if (!this._docked) return;
    if (tab === 'mixer' && !this._wide) return this._pocket ? this._pocketTo('mix') : this._startTry();
    if (tab === was) return this._showDock();
    if (tab === 'mixer' && was && was !== 'diagrams') this._tabBefore = was;   // what comes back after it
    if (was === 'diagrams' && tab) {
      this._comparisonView?.stopChoosing();
      $('diagrams').hidden = true;
    }
    this._tab = tab;
    document.body.dataset.dock = tab || '';
    this._placeTrail();
    if (was === 'timeline') this._showTimeline(false, false, keep);
    $('mc-modal').hidden = !ANALYSES[tab];
    if (ANALYSES[tab]) this._showAnalysis(tab);
    if (!tab || tab === 'mixer') this._focusDock(false);
    this._sizeDock();
    if (tab === 'timeline') { this._showSource(false); this._showTimeline(true, pointer); }
    if (tab === 'mixer') this._showSource(true);
    this._showDock();
  }

  _fieldEntryState() {
    const button = document.getElementById('field-entry');
    const pocket = !!this._pocket && !this._activeFeature;
    const active = pocket || !!(this._wide && !this._activeFeature && !this._runShown && this._tab === 'mixer');
    button.setAttribute('aria-pressed',String(active));
    button.title = !this.diagram.nodes.size ? 'Choose a template for Fieldwork' :
      pocket ? (this._pocketWanted?.back ? 'Switch Fieldwork to the small panel' : 'Close Fieldwork') :
      !this._docked ? 'Open Fieldwork' :
      active ? 'Switch Fieldwork to the small panel' : 'Open Fieldwork and Mixer';
  }

  _showSources() {
    const $ = i => document.getElementById(i), k = this._knob;
    const trial = $('try-canvas'), preview = $('dock-preview'), panelOnly = trial && !k;
    if (!this._docked || !panelOnly) this._trialOnNodes = false;
    const point = panelOnly && this._trialPoint;
    const shown = point && this._trialOnNodes;
    const ended = shown && point.at > point.end;
    if (shown && !ended) this._overlay ||= new FieldOverlay(this.renderer);
    this._overlay?.showTrial(shown && !ended ? point : null);
    if (!this._docked) return;

    const at = this._scrubIndex ?? this._replayAt;
    const entry = at == null ? null : this.engine.history[at];
    const run = entry ? `Replay ${entry.step}` : `Live ${this.engine.step}`;
    const last = k?.view?.last ?? 0;
    const field = k ? `${trial ? 'Fieldwork' : 'Preview'} ${Math.min(this._lookedAt() ?? last, last)}` : 'Preview';
    this._write($('dock-live'), run);
    $('dock-live').setAttribute('aria-pressed', String(!k || !!this._runShown));
    $('dock-source').setAttribute('aria-label', panelOnly ? 'Canvas and parameter trial' : 'Shown on the canvas');
    if (trial) {
      const note = ended ? ' · Trial ended at ' + point.end : shown ? ' · Trial ' + point.at : '';
      this._write(trial, (!k || this._runShown ? run : field) + note);
    }
    if (point) {
      const partial = point.series.size < $('try-outcome').options.length;
      this._write(preview, shown ? (ended ? 'Trial ended' : 'Trial ' + point.at) : 'Show on nodes');
      preview.title = shown ? 'Hide trial readings' : 'Show trial readings at this step. Counts and wires stay on the run.';
      if (partial) preview.title += ' Limited to the selection and nearby nodes.';
      preview.setAttribute('aria-pressed', String(!!shown));
    } else {
      this._write(preview, panelOnly ? 'View trial' : field);
      preview.title = panelOnly ? 'Inspect the trial over time without changing the canvas' : 'What you try, against the model';
      if (panelOnly) preview.removeAttribute('aria-pressed');
      else preview.setAttribute('aria-pressed', String(!!k && !this._runShown));
    }
  }

  // What the bar says.
  _showDock() {
    this._fieldEntryState();
    if (!this._docked) return;
    const $ = i => document.getElementById(i), k = this._knob, { history } = this.engine, at = this._scrubIndex ?? this._replayAt, entry = at == null ? null : history[at];
    for (const b of $('dock-bar').querySelectorAll('[data-tab]')) {
      const busy = this._runPane === b.dataset.tab;
      b.setAttribute('aria-expanded', String(b.dataset.tab === this._tab));
      b.classList.toggle('busy', busy);
      b.title = busy ? `${b.dataset.title}. Running` : b.dataset.title;
    }
    this._showSources();
    $('dock-focus').hidden = !this._tab || this._tab === 'mixer';
    $('knob-size').hidden = !this._tab || !!this._focused;
    if (this._tab === 'timeline') this._showClock(entry);
    if (this._tab === 'batch') this._batchReplayStep(entry);
    if (ANALYSES[this._tab]) this._noteAnalysis();
    const trace = $('knob-trace'), solo = this._tab === 'timeline' && !!k && this.timeline._soloNode === k.watch;
    trace.setAttribute('aria-pressed', String(solo));
    const queue = this.diagram.nodes.get(k?.watch)?.type === NodeType.QUEUE;
    this._write(trace.lastChild,queue ? ' Live stock' : ' Live trace');
    trace.title = queue ? 'In system on the live Timeline, not queue losses' : 'Only the watched node in the timeline of the run on screen';
    this._showWay(solo);
  }

  // Carry only the replay time across. Batch outcomes are not the replayed run,
  // and merely switching tabs must not overwrite a previous batch reading.
  _batchReplayStep(entry) {
    const button = document.getElementById('mc-replay-step');
    if (!button) return;
    button.hidden = !entry;
    if (!entry) return;
    const at = document.getElementById('mc-at'), value = String(entry.step);
    const available = !!at && [...at.options].some(o => o.value === value);
    button.disabled = !available;
    this._write(button, available ? 'Use replay step ' + value : 'Replay step ' + value + ' not sampled');
    button.onclick = available ? () => {
      at.value = value;
      at.dispatchEvent(new Event('change', { bubbles: true }));
      at.focus({ preventScroll: true });
      this._announce('Batch outcomes at step ' + value);
    } : null;
  }

  // In the heading of what is open: the node that is watched, and the way back to what is tried.
  // The small panel is on the canvas all along, so there is nothing to go back to from there.
  _showWay(solo) {
    const $ = i => document.getElementById(i), k = this._knob, way = $('dock-way'), watch = $('dock-watch'), line = this._tab === 'timeline', n = this.diagram.nodes.get(k?.watch), at = n ? this._watchedResult() : null;
    // Its row in a table has a mark, also before anything is pressed.
    const row = at?.cells ? at : null;
    if (row !== this._watchedRow) { this._watchedRow?.classList.remove('watched-row'); row?.classList.add('watched-row'); this._watchedRow = row; }
    way.hidden = !k || !this._tab || this._tab === 'mixer' || this._tab === 'diagrams';
    if (way.hidden) return;
    const after = $(line ? 'tl-cover' : 'mc-scope');
    if (way.previousElementSibling !== after) after.after(way);
    watch.hidden = !n || !(line ? !$('timeline').classList.contains('blank') : at);
    this._write(watch.lastElementChild, (n?.label || n?.type || '') + (k.measure ? ' · In system' : ''));
    if (line) watch.setAttribute('aria-pressed', String(solo)); else watch.removeAttribute('aria-pressed');
    watch.title = `${watch.textContent}. ${line ? (solo ? 'Show the lines that were there before' : 'Only this line') : 'Go to it in this result'}`;
    $('dock-back').hidden = !this._wide;
  }

  // Where the result on screen has the watched node: a menu that shows one node at a time, or its row in a table. A search
  // is about one measure, and a node that no parameter moved has no row: there is nowhere to go then.
  _watchedResult() {
    const $ = i => document.getElementById(i), id = this._knob?.watch, menu = $('mc-bands-node');
    if (this._tab === 'batch') {
      if (menu && [...menu.options].some(o => o.value === id)) return menu;
      return $('mc-outcomes')?.tBodies[0].rows[this._mcLast?.nodes.findIndex(n => n.id === id)] || null;
    }
    const at = ANALYSES[this._tab] && id ? $('mc-results').querySelector(`[data-node="${CSS.escape(id)}"]`) : null;
    return at?.closest('select') || at;
  }

  _toWatched() {
    const id = this._knob.watch, out = document.getElementById('mc-results');
    if (this._tab === 'timeline') { this.timeline.soloNode(this.timeline._soloNode === id ? null : id); return this._showDock(); }
    let at = this._watchedResult();
    if (!at) return;
    if (at.options) {
      // Grid values are metric indexes, not node IDs. A numeric-looking ID can match both.
      const option = [...at.options].find(o => (this._tab === 'batch' ? o.value : o.dataset.node) === id);
      if (!option) return;
      at.value = option.value;
      at.dispatchEvent(new Event('change', { bubbles: true }));
      at = this._watchedResult();   // the grid is drawn again, with its menu
      if (!at) return;
    }
    const part = at.closest('.mc-bands, .mc-section-row') || at;
    out.scrollTop += part.getBoundingClientRect().top - out.getBoundingClientRect().top - (part === at ? out.clientHeight / 2 : 4);
    this._announce(at.cells ? [...at.cells].map(c => c.textContent.trim()).filter(Boolean).join(', ') : `${document.getElementById('dock-watch').textContent}, ${this._tab === 'batch' ? 'spread over time' : 'in the grid'}`);
  }

  // ── Live and Preview ──
  // A replay is put away with its step while the canvas shows what is tried.
  _showSource(preview) {
    if (!this._docked) return;
    if (preview && !this._knob) return this._startTry();
    const live = !preview;
    if (live === !!this._runShown) return this._showDock();
    this._runShown = live;
    if (preview && this._scrubIndex != null) { const at = this._scrubIndex; this._exitScrub(); this._replayAt = at; }
    else if (live && this._replayAt != null) { const at = this._replayAt; this._replayAt = null; this._scrubTo(at); }
    this._showMarks();
    this._showDock();
  }

  // Nothing is tried any more: the canvas has the run again, at the step it was replayed at.
  _endPreview() {
    const at = this._replayAt;
    this._replayAt = null;
    this._runShown = false;
    if (at != null) this._scrubTo(at);
    this._showDock();
  }

  // The mixer or the preview from the bar, with nothing open: the selected item, else the one tried last, else the first that has a setting that matters while it runs.
  _tryTarget() {
    const d = this.diagram, has = id => (id && knobsOf(d, id).length ? id : null), all = this._knob ? [] : [...this._allKnobs().values()];
    return this._knob?.id || has(this._selectedId) || has(this._lastTry) || (all.find(x => ['inputAmount', 'processTime', 'servers', 'capacity', 'rate'].includes(x.key)) || all[0])?.id;
  }

  _startTry() {
    const id = this._tryTarget();
    if (!id) {
      if (this._trySelectedParams()) return;
      return this._toast('There is nothing to turn in this diagram yet');
    }
    this._compact = false;
    try { localStorage.removeItem('sim_try_compact'); } catch (e) { /* only for this visit */ }
    if (this._knob) this._syncWide(); else this._openKnob(id, true);
  }

  // ── The timeline ──
  _showClock(entry) {
    const $ = i => document.getElementById(i), { history, step, running, ended } = this.engine, last = history.at(-1)?.step ?? 0, stride = history.length > 1 ? history[1].step - history[0].step : 1;
    const ghost = this._branches.some(b => b.visible && b.history.length > 1), blank = history.length < 2 && !ghost && !running, nodes = this.diagram.nodes.size;
    this._write($('tl-clock'), entry ? `Replay ${entry.step} of ${step}` : `Live ${step}`);
    $('tl-clock').classList.toggle('replay', !!entry);
    this._write($('tl-cover'), blank ? '' : stride > 1 ? `Every ${stride} steps to ${last}` : 'Every step');
    $('timeline').classList.toggle('blank', blank);
    $('tl-first').hidden = !nodes || !!ended;
    this._write($('tl-why'), !nodes ? 'Add a node first' : ended ? 'The run has ended. Reset to run again' : 'The run on screen, without what you try');
  }

  // The watched node alone in the timeline, and back to the lines that were there.
  _traceLive() {
    const id = this._knob?.watch, on = this._tab === 'timeline' && this.timeline._soloNode === id;
    this.timeline.soloNode(on ? null : id);
    this._dockTab(!on ? 'timeline' : this._pocket ? null : 'mixer');
  }

  // ── The analyses ──
  // Each has a results element of its own. Only the one looked at is in the page: what is in them is found by id.
  _swapPane(mode) {
    if (mode === this._pane) return;
    const panes = this._panes, from = panes[this._pane] ||= {}, to = panes[mode] ||= {}, out = document.getElementById('mc-results');
    Object.assign(from, { out, top: out.scrollTop, left: out.scrollLeft, read: Object.fromEntries(RESULT.map(n => [n, this[n]])) });
    if (!to.out) { to.out = out.cloneNode(false); to.read = {}; }
    out.replaceWith(to.out);
    for (const n of RESULT) this[n] = to.read[n] ?? null;
    this._pane = mode;
    to.out.setAttribute('aria-label', ANALYSES[mode].name + ', results');
    Object.assign(to.out, { scrollTop: to.top || 0, scrollLeft: to.left || 0 });
  }

  _showAnalysis(mode) {
    const $ = i => document.getElementById(i), { name, head } = ANALYSES[mode];
    this._swapPane(mode);
    [...$('mc-modal').querySelectorAll('.mc-section')].forEach((s, i) => { s.hidden = i !== head; });
    $('mc-title').textContent = name;
    $('mc-results').setAttribute('aria-label', `${name}, results`);
    $('mc-runs').max = mode === 'batch' ? MC_MOST_RUNS : 1000;
    this._fillAnalysis();
    this._markMCStale();
  }

  // The menus are filled again only when there is something else to choose, and what was chosen stays while it can.
  _refillAnalysis(fill) {
    const { params = {}, nodes } = this.diagram, key = JSON.stringify([Object.entries(params).map(([n, v]) => [n, isFinite(v) && v !== 0]), [...nodes.values()].map(n => [n.id, n.label, n.type])]);
    if (key === this._fillKey) return;
    const fields = [...document.querySelectorAll('.mc-controls :is(input, select)')].filter(e => e.id !== 'mc-seek-metric'), was = fields.map(e => e.value), first = !this._fillKey;
    this._fillKey = key;
    fill();
    if (!first && fields.every((e, i) => e.tagName !== 'SELECT' || [...e.options].some(o => o.value === was[i]))) {
      this._pickSweep2(was[fields.findIndex(e => e.id === 'mc-sweep-param2')]);
      fields.forEach((e, i) => { e.value = was[i]; });
    }
    // One runs meanwhile: its end gives the buttons back as they are now.
    if (this._mcBusy) for (const id of ['mc-run', 'mc-sweep-run', 'mc-seek-run', 'mc-sens-run']) { const b = document.getElementById(id); this._mcPrevDisabled[id] = id !== 'mc-run' && b.disabled; b.disabled = true; }
  }

  _settingsOf(mode) {
    const modal = document.getElementById('mc-modal'), groups = [modal.querySelector('.mc-settings'), modal.querySelectorAll('.mc-section')[ANALYSES[mode].head]];
    const settings = {};
    for (const group of groups) for (const e of group.querySelectorAll('input, select')) {
      if (e.id.startsWith('mc-sweep2-') && !document.getElementById('mc-sweep-param2').value) continue;
      settings[e.id] = e.selectedOptions?.[0]?.textContent ?? e.value;
    }
    return settings;
  }

  _noteAnalysis() {
    const note = document.getElementById('mc-note'), sent = this._mcKept?.settings;
    let message = '';
    if (this._runPane && this._runPane !== this._pane) message = ANALYSES[this._runPane].name + ' is running. Cancel it there';
    else if (!this._runPane && sent) {
      const now = this._settingsOf(this._pane), changes = [];
      for (const [id, value] of Object.entries(now)) {
        if (!(id in sent) || sent[id] === value) continue;
        const e = document.getElementById(id);
        const label = e.getAttribute('aria-label') || e.labels?.[0]?.firstChild?.textContent.trim() || id;
        const name = id === 'mc-sweep-param2' ? 'Second parameter' : id.startsWith('mc-sweep2-') ? 'Second ' + label : label;
        changes.push(name + ' ' + (sent[id] || '—') + ' → ' + (value || '—'));
      }
      if (changes.length) message = 'Result → controls: ' + changes.join(' · ');
    }
    this._write(note, message);
    if (note.title !== message) note.title = message;
  }

  // The dialog shows one instrument at a time but still owns separate results.
  // Switch before progress replaces anything, so both the old view and the
  // previous result of the instrument being run can survive cancellation.
  _runOutput(mode) {
    this._runOrigin = !this._docked && mode !== this._pane && this._mcKept ? this._pane : null;
    if (!this._docked) this._swapPane(mode);
    this._runPane = mode;
    return document.getElementById('mc-results');
  }

  _runStarts() {
    // Cancel restores the kept object; it must restore its settings with it.
    this._mcKept.settings ??= this._settingsOf(this._runPane);
    this._showDock();
  }

  // What a run ends with is written with its own panel in the page, and the one looked at is put back right after.
  _runFront() {
    if (!this._runPane || this._pane === this._runPane) return;
    const a = document.activeElement;
    this._runBack = { pane: this._pane, focus: document.getElementById('mc-results').contains(a) ? a : null };
    this._swapPane(this._runPane);
  }

  // True when the panel of the run that ended is the one looked at.
  _runEnds() {
    const back = this._runBack, mode = this._runPane, seen = this._docked ? !back && this._tab === mode : !document.getElementById('mc-overlay').classList.contains('hidden');
    this._runBack = this._runPane = this._runOrigin = null;
    if (back) { this._swapPane(back.pane); back.focus?.focus({ preventScroll: true }); }
    if (this._docked && !seen) this._toast(`${ANALYSES[mode]?.name || 'Analysis'} has ended`);
    this._showDock();
    return seen;
  }

  // ── Size ──
  _dockKind() { return ANALYSES[this._tab] ? 'analysis' : this._tab; }

  _sizeDock(h) {
    const $ = i => document.getElementById(i), kind = this._dockKind(), sizes = this._dockSizes ||= {}, bar = $('knob-size'), main = $('main');
    if (!kind) { main.style.setProperty('--dock', '0px'); this.renderer._rect = null; this._minimap?.update(); return; }
    const max = Math.max(DOCK.min, main.clientHeight - $('dock-bar').offsetHeight - $('field-hint').offsetHeight - DOCK.canvas);
    h = Math.round(Math.max(DOCK.min, Math.min(max, h ?? sizes[kind] ?? DOCK.start[kind])));
    main.style.setProperty('--dock', `${h}px`);
    for (const [a, v] of [['now', h], ['min', DOCK.min], ['max', max], ['text', `${h} pixels`]]) bar.setAttribute(`aria-value${a}`, String(v));
    this.renderer._rect = null;
    if (this._tab === 'timeline') this.timeline.update();
    this._minimap?.update();
    return sizes[kind] = h;
  }

  // The dock takes the whole window under the top bar, and gives it back as it was.
  _focusDock(on) {
    if (on === !!this._focused) return;
    this._focused = on;
    const b = document.getElementById('dock-focus');
    document.body.classList.toggle('dock-focus', on);
    b.textContent = on ? 'Restore' : 'Focus';
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Back beside the canvas' : 'Give this the whole window';
    this.renderer._rect = null;
    if (this._tab === 'timeline') this.timeline.update();
    this._showDock();
  }

  _bindDock() {
    this._dockBound = true;
    const $ = i => document.getElementById(i), bar = $('knob-size'), modal = $('mc-modal');
    for (const b of $('dock-bar').querySelectorAll('[data-tab]')) { b.dataset.title = b.title; b.onclick = e => this._dockTab(b.dataset.tab === this._tab ? null : b.dataset.tab, { pointer: e.detail > 0 }); }
    $('dock-live').onclick = () => { if ((this._runShown || !this._knob) && this._scrubIndex != null) this._exitScrub(); else this._showSource(false); };
    $('dock-preview').onclick = () => {
      if (!this._knob && $('try-canvas')) {
        if (this._trialPoint) {
          this._trialOnNodes = !this._trialOnNodes;
          this._showSources();
          return $('try-plot').focus();
        }
        const toggle = $('try-paths');
        if (toggle.disabled) return $('try-steps').focus();
        if ($('try-chart').hidden) toggle.click();
        return ($('try-chart').style.visibility === 'hidden' ? toggle : $('try-plot')).focus();
      }
      this._showSource(true);
    };
    $('dock-focus').onclick = () => this._focusDock(!this._focused);
    $('knob-trace').onclick = () => this._traceLive();
    $('dock-watch').onclick = () => this._toWatched();
    $('dock-back').onclick = () => { this._dockTab('mixer'); document.querySelector('#dock-bar [data-tab=mixer]').focus(); };
    $('tl-legend').addEventListener('click', () => this._showDock());   // the lines can come back there too
    $('tl-first').onclick = () => { this._jumpSteps(20); $('tl-range').focus({ preventScroll: true }); };
    // Anything done to the run shows the run, and anything done to what is tried shows that.
    for (const id of ['btn-run', 'btn-step', 'btn-reset']) $(id).addEventListener('click', () => { this._replayAt = null; if (this._knob) this._showSource(false); });
    for (const type of ['pointerdown', 'input']) document.addEventListener(type, e => { if (this._runShown && this._knob && e.target.closest?.('.knob-side, #knob-held') && !e.target.closest('#knob-trace, .knob-corner')) this._showSource(true); }, true);
    // A dialog kept its keys from the canvas, a panel beside it has to do that itself. Undo and the like go through.
    modal.addEventListener('keydown', e => {
      if (!this._docked || e.ctrlKey || e.metaKey) return;
      e.stopPropagation();
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (this._focused) this._focusDock(false); else this._leaveDock();
    });
    modal.addEventListener('input', () => { if (this._docked) this._noteAnalysis(); });
    let drag = null;
    const end = back => { if (!drag) return; if (back) this._sizeDock(drag.h); drag = null; bar.classList.remove('on'); };
    const h = () => this._dockSizes[this._dockKind()];
    bar.onpointerdown = e => { if (e.button !== 0) return; e.preventDefault(); bar.focus(); bar.setPointerCapture(e.pointerId); drag = { id: e.pointerId, y: e.clientY, h: h() }; bar.classList.add('on'); };
    bar.onpointermove = e => { if (drag?.id === e.pointerId) this._sizeDock(drag.h + drag.y - e.clientY); };
    bar.onpointerup = () => end(false);
    bar.onpointercancel = () => end(true);
    bar.ondblclick = () => this._sizeDock(DOCK.start[this._dockKind()]);
    bar.onkeydown = e => {
      if (e.key === 'Escape' && drag) { e.stopPropagation(); return end(true); }
      const to = { ArrowUp: h() + DOCK.step, ArrowDown: h() - DOCK.step, Home: DOCK.min, End: Infinity, Enter: DOCK.start[this._dockKind()] }[e.key];
      if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation();
      this._sizeDock(to);
    };
    window.addEventListener('resize', () => { if (this._docked && this._tab) this._sizeDock(); });
  }

  // Closed from inside: the keyboard goes to the button that opens it again.
  _leaveDock() {
    const tab = this._tab;
    this._dockTab(null);
    document.querySelector(`#dock-bar [data-tab="${tab}"]`)?.focus();
  }
}
App._mixin(AppDock);
