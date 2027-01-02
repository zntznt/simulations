// Monte Carlo, parameter sweeps, and sensitivity analysis.
//
// These methods were split out of app.js to keep the App class manageable.
// They are mixed onto App.prototype below, so every call site is unchanged
// (this._x(), window.app._x()). Load order in index.html: after app.js, which
// defines class App; the DOMContentLoaded handler that does `new App()` runs
// only after every sync <script> has executed, so the prototype is complete
// by construction time.

const MC_MOST_RUNS = 5000;

class AppAnalysis {
  // ── Monte Carlo ─────────────────────────────────────────────────────────────

  _openMonteCarlo() {
    if (this._docked) { this._dockTab('batch'); document.getElementById('mc-runs').focus({ preventScroll: true }); return; }
    this.engine.stop();
    this._syncRunButton();
    this._fillAnalysis();
    this._markMCStale();
    this._showModal('mc-overlay');
  }

  // What there is to choose from in the diagram, and what a batch leaves out of the run on screen.
  _fillAnalysis() {
    // The last result is still there, selection and all, until another replaces it.
    if (!this._mcKept) document.getElementById('mc-results').innerHTML = '<p class="mc-empty">Choose runs &amp; steps, then press Run.</p>';
    const n = this.engine.moves.length, left = document.getElementById('mc-moves');
    left.classList.toggle('hidden', !n);
    const count = (n, what) => (n ? [`${n} ${what}${n === 1 ? '' : 's'}`] : []), { moves } = this.engine;
    left.textContent = `Leaves out ${[...count(moves.filter(m => !m.clicks).length, 'change'), ...count(moves.reduce((t, m) => t + (m.clicks || 0), 0), 'click')].join(' and ')} made in this run`;
    if (this._docked) this._refillAnalysis(() => this._fillMenus()); else this._fillMenus();
  }

  _fillMenus() {
    // Sweep needs a named parameter to vary — offer whatever the diagram defines.
    const sel = document.getElementById('mc-sweep-param');
    sel.innerHTML = '';
    const names = Object.keys(this.diagram.params || {});
    document.getElementById('mc-param-hint').classList.toggle('hidden', names.length > 0);
    if (!names.length) {
      sel.appendChild(new Option('(no parameters)', ''));
      sel.disabled = true;
      document.getElementById('mc-sweep-run').disabled = true;
      sel.title = 'Define parameters in the Params rail panel to sweep them';
    } else {
      sel.disabled = false;
      document.getElementById('mc-sweep-run').disabled = false;
      for (const n of names) sel.appendChild(new Option(n, n));
      this._seedSweepRange(names[0]);
    }
    // An optional second parameter turns the sweep into a grid over both.
    const sel2 = document.getElementById('mc-sweep-param2');
    sel2.innerHTML = '';
    sel2.appendChild(new Option('(none)', ''));
    for (const n of names) sel2.appendChild(new Option(n, n));
    sel2.disabled = names.length < 2;
    this._pickSweep2('');
    // Find a setting: every measure the batch tools know, any numeric parameter.
    const metrics = this._seekMetrics(1), pick = document.getElementById('mc-seek-metric'), knob = document.getElementById('mc-seek-param');
    const was = pick.selectedOptions[0]?.textContent;
    pick.replaceChildren(...metrics.map((m, i) => new Option(m.label.replace(/ \(capped at \d+\)/, ''), i)));
    // A share of runs is the usual target, so start on the first one there is.
    pick.selectedIndex = Math.max(0, [...pick.options].findIndex(o => o.textContent === was) >= 0
      ? [...pick.options].findIndex(o => o.textContent === was) : metrics.findIndex(m => / reached \(%\)$/.test(m.label)));
    const knobs = names.filter(n => isFinite(this.diagram.params[n]));
    knob.replaceChildren(...(knobs.length ? knobs.map(n => new Option(n, n)) : [new Option('(no parameters)', '')]));
    knob.disabled = !knobs.length;
    document.getElementById('mc-seek-run').disabled = !knobs.length || !metrics.length;
    if (knobs.length) this._seedSeek(knobs[0]);
    // Sensitivity needs at least one parameter with a non-zero value (a percent
    // perturbation of 0 is a no-op).
    const sensBtn = document.getElementById('mc-sens-run');
    const hasNonZero = names.some(n => isFinite(this.diagram.params[n]) && this.diagram.params[n] !== 0);
    sensBtn.disabled = !hasNonZero;
    sensBtn.title = hasNonZero
      ? 'Perturb each parameter ±10% and heatmap which parameters move which nodes the most'
      : 'Define a non-zero parameter in the Params rail panel to run a sensitivity analysis';
  }

  // Seed the sweep's from/to around a parameter's current value. This ran once,
  // for the first parameter in the list, and nothing re-ran it when the user
  // picked a different one: sweeping any other parameter silently used the
  // first one's range, which for a rate of 3 against a capacity of 500 meant
  // sweeping 1.5 to 4.5.
  _seedSweepRange(name, prefix = 'mc-sweep') {
    const cur = this.diagram.params[name];
    if (!isFinite(cur)) return;
    const round = v => Math.round(v * 100) / 100;
    // A parameter sitting at 0 has no scale to spread around, so offer a small
    // absolute range rather than 0 to 0.
    const from = cur === 0 ? 0 : round(cur * 0.5);
    const to = cur === 0 ? 1 : round(cur * 1.5);
    document.getElementById(`${prefix}-from`).value = from;
    document.getElementById(`${prefix}-to`).value = to;
  }

  // The second sweep parameter: its range fields only apply when one is picked.
  _pickSweep2(name) {
    document.getElementById('mc-sweep-param2').value = name;
    for (const k of ['from', 'to', 'count']) document.getElementById(`mc-sweep2-${k}`).disabled = !name;
    if (name) this._seedSweepRange(name, 'mc-sweep2');
  }

  // Read a numeric field, clamp it to the range the runner accepts, and write
  // the value actually used back into the field. Out-of-range or empty input
  // used to be replaced silently while the field kept showing it.
  _mcNum(id, min, max, fallback, int = true) {
    const el = document.getElementById(id);
    let v = int ? parseInt(el.value, 10) : parseFloat(el.value);
    v = isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    el.value = v;
    return v;
  }

  _mcSeed() {
    return document.getElementById('mc-seed').value.trim();
  }

  // Progress with a Cancel button. The button is rendered once; subsequent
  // progress updates only rewrite the text span, so the click handler survives.
  // Sets this._mcCancel, which every runner passes to the engine as shouldCancel.
  // Also freezes the model being run, which the result is kept with, and sets the
  // result on screen aside in case this run is cancelled. Adding runs to a result keeps
  // the model it was made from (`kept`).
  _mcBeginProgress(mode, kept = null) {
    const out = this._runOutput(mode);
    const { _gridLast, _sweepLast, _sensLast, _mcView } = this;   // what its exports and menus read
    this._mcBefore = this._mcKept && { kept: this._mcKept, last: this._mcLast, shown: [...out.childNodes], top: out.scrollTop, left: out.scrollLeft, read: { _gridLast, _sweepLast, _sensLast, _mcView } };
    const base = kept ? null : structuredClone(this.diagram.toJSON());
    this._mcKept = kept || { base, key: modelKey(base) };
    this._mcLast = null;
    this._mcCancel = false;
    // Mono status line + slim lime progress bar + a red-outline Cancel. The
    // block is rendered once; updates only touch the text and the bar width,
    // so the click handler survives.
    out.innerHTML = '<div class="mc-progress"><p class="mc-empty">'
      + '<span class="mc-prog-text"></span>'
      + '<button class="btn mc-cancel-btn" id="mc-cancel">Cancel</button></p>'
      + '<div class="mc-progress-bar"><div style="width:0%"></div></div></div>';
    out.querySelector('.mc-prog-text').textContent = ANALYSES[mode].label;
    document.getElementById('mc-cancel').addEventListener('click', () => {
      this._mcCancel = true;
      const b = document.getElementById('mc-cancel');
      if (b) { b.disabled = true; b.textContent = 'Cancelling…'; }
    });
    this._runStarts();
    this._mcSetRunning(true);
    return out;
  }

  // Back to the result that was there before the cancelled run, if any.
  _mcCancelled(out, error) {
    this._runFront();
    const { kept = null, last = null, shown = [], top = 0, left = 0, read } = this._mcBefore || {};
    this._mcKept = kept; this._mcLast = last; Object.assign(this, read);
    out.replaceChildren(...shown);
    Object.assign(out, { scrollTop: top, scrollLeft: left });
    if (this._runOrigin && !this._docked) {
      this._swapPane(this._runOrigin);
      out = document.getElementById('mc-results');
    }
    this._mcSay(out, error ? this._failedText(error, this._mcKept) :
      this._mcKept ? 'Cancelled. This is the result from before.' : 'Cancelled.');
    this._markMCStale();
  }

  // For a batch or check that broke off: it gives no numbers, not even for the runs it did play.
  // Says what is on screen instead. The error itself goes to the console.
  _failedText(e, before) {
    console.error(e);
    return `Stopped on an error: ${String(e?.message || e).replace(/\.$/, '')}. ${before ? 'This is the result from before.' : 'No result.'}`;
  }

  // Why there is no new result, above the last one if there is one.
  _mcSay(out, text) {
    document.getElementById('mc-say')?.remove();
    const p = Object.assign(document.createElement('p'), { id: 'mc-say', className: 'mc-empty', textContent: text });
    if (this._mcKept) out.prepend(p); else out.replaceChildren(p);
    document.getElementById('mc-status').textContent = text;
  }

  _mcSetProgress(out, label, done = null, total = null) {
    const t = out.querySelector('.mc-prog-text');
    if (t) t.textContent = label;
    else out.innerHTML = `<p class="mc-empty">${this._esc(label)}</p>`;
    if (done != null && total > 0) {
      const bar = out.querySelector('.mc-progress-bar > div');
      if (bar) bar.style.width = `${Math.round(done / total * 100)}%`;
    }
  }

  // Disable the three run buttons during a batch (and restore each to its prior
  // state afterwards — sweep/sensitivity may be conditionally disabled).
  _mcSetRunning(on) {
    const ids = ['mc-run', 'mc-sweep-run', 'mc-seek-run', 'mc-sens-run'];
    const out = document.getElementById('mc-results');
    const status = document.getElementById('mc-status');
    if (on) {
      // Disabling the button that was just pressed drops focus to <body>; the
      // progress block's Cancel is the one control that still means something.
      const pressed = ids.includes(document.activeElement && document.activeElement.id);
      this._mcPrevDisabled = {};
      for (const id of ids) {
        const b = document.getElementById(id);
        if (b) { this._mcPrevDisabled[id] = b.disabled; b.disabled = true; }
      }
      if (status) status.textContent = '';
      if (pressed) (document.getElementById('mc-cancel') || out).focus();
    } else {
      for (const id of ids) {
        const b = document.getElementById(id);
        if (b) b.disabled = this._mcPrevDisabled ? !!this._mcPrevDisabled[id] : false;
      }
      this._mcBefore = null;
      // Finished: say so, and hand focus to the results if it was on the run
      // controls (now gone or re-enabled) rather than somewhere the user chose.
      if (!this._runEnds()) return;
      const first = out.querySelector('p:not(#mc-outdated)');
      // Not when there is no new result: _mcSay has said why.
      if (status && !document.getElementById('mc-say')) status.textContent = `Results ready. ${first ? first.textContent.trim() : ''}`.trim();
      const a = document.activeElement;
      if (!a || a === document.body || !a.isConnected || ids.includes(a.id) || out.contains(a)) out.focus();
    }
  }

  async _runMonteCarlo() {
    const runs = this._mcNum('mc-runs', 1, MC_MOST_RUNS, 100);
    const steps = this._mcNum('mc-steps', 1, 5000, 200);
    await this._playBatch(runs, steps);
  }

  // More runs of the batch on screen: the same frozen model, seed and steps, new run
  // numbers. What was being looked at stays, or says why it cannot.
  async _addRuns(view) {
    const res = this._mcLast, more = this._mcNum('mc-more-runs', 1, MC_MOST_RUNS - res.runs, Math.min(100, MC_MOST_RUNS - res.runs));
    await this._playBatch(res.runs + more, res.maxSteps, { prior: res, kept: this._mcKept, view: view() });
    const add = document.getElementById('mc-add'), lost = document.getElementById('mc-lost');
    if (lost && this._mcLast !== res) document.getElementById('mc-status').textContent += ' ' + lost.textContent;
    if (add && !add.disabled && document.activeElement === document.getElementById('mc-results')) add.focus();
  }

  async _playBatch(runs, steps, { prior = null, kept = null, view = null } = {}) {
    if (this._mcBusy) return;
    this._mcBusy = true;
    const out = this._mcBeginProgress('batch', kept);
    if (prior) {
      const cancel = document.getElementById('mc-cancel');
      cancel.onkeydown = e => this._onePress(e);
      cancel.focus();
    }

    try {
      const t0 = performance.now();
      // With no seed anywhere, one is picked here and shown, so these exact runs can be
      // had again. The next batch still picks its own.
      const { base } = this._mcKept;
      const res = await this.engine.runMonteCarloAsync(runs, steps, {
        baseJSON: base, seed: prior ? prior.seed : this._mcSeed() || base.seed || Math.random().toString(36).slice(2, 10), keepSeries: true, prior,
        shouldCancel: () => this._mcCancel,
        onProgress: (done, total) => this._mcSetProgress(out, `Running… ${done} / ${total}`, done, total),
      });
      if (!res) { this._mcCancelled(out); return; }
      this._runFront();
      if (!res.nodes.length) {
        this._mcKept = null;
        this._mcSay(out, 'This diagram has no nodes that hold a value, so there is nothing to measure. Add a pool, then run the batch again.');
        return;
      }
      const ms = Math.round(performance.now() - t0);
      this._mcLast = res;
      // Extra trials extend the original batch, not the current form values.
      if (prior) this._mcKept = { ...this._mcKept, settings: { ...kept.settings, 'mc-runs': String(res.runs) } };

      const mcName = base.meta.name || 'Untitled';
      let html = `<p class="mc-summary">${res.runs} runs × ${res.maxSteps} steps`
        + ` for <b>${this._esc(mcName)}</b>`
        + (res.seed ? `, seed <b>${this._esc(res.seed)}</b>` : '')
        + ` <span style="color:var(--text-dim)">(${prior ? `${res.runs - prior.runs} added, ` : ''}${ms} ms)</span>`;
      if (res.endStep) html += '<br>' + this._esc(goalSummary(res));
      html += '</p>';
      if (res.endSteps && res.endSteps.length) {
        html += '<div class="mc-bands"><div class="mc-bands-head"><b>Time to goal</b></div>'
          + this._goalCurve(res) + '</div>';
      }
      if (res.marks.length) {
        const cells = (row, tag) => '<tr>' + row.map(c => `<${tag}>${this._esc(c)}</${tag}>`).join('') + '</tr>';
        html += '<div class="mc-bands-head"><b>Milestones</b></div><div class="mc-table-wrap"><table id="mc-marks"><thead>'
          + cells(MARK_COLUMNS, 'th') + '</thead><tbody>' + markRows(res).map(r => cells(r, 'td')).join('') + '</tbody></table></div>';
      }

      const noSpread = res.nodes.every(n => n.min === n.max &&
        (!n.series || n.bands.steps.every((_, k) => {
          const v = SimEngine.seriesColumn(n.series, k);
          return v.every(x => x === v[0]);
        })));
      const recorded = res.nodes[0].bands?.steps;
      if (noSpread) html += `<p class="mc-stale-badge">${sameSummary(res)}</p>`;
      html += '<details id="mc-reading"><summary></summary>'
        + '<div class="mc-bin-tools"><label>Node <select id="mc-bin-node"></select></label>'
        + '<div class="mc-reader"><div id="mc-profile" aria-hidden="true"></div><input type="range" min="0" step="1" id="mc-bin-range" aria-label="Inspect populated bars"></div>'
        + '<output id="mc-bin-value" for="mc-bin-range"></output>'
        + '<button class="btn" id="mc-bin-mark">Select bar</button></div></details>'
        + '<div class="mc-bands-head"><b>Outcomes</b>'
        + (recorded ? '<label>At <select id="mc-at"><option value="">the end of each run</option>' + recorded.map(t => `<option value="${t}">step ${t}</option>`).join('')
          + '</select></label>' : 'Final values only (batch too large for time samples)')
        + '<button id="mc-replay-step" class="btn" hidden></button>'
        // Only a goal ends runs early, and only then do the two readings differ.
        + (recorded && res.endAt.some(e => e != null) ? '<label>Count <select id="mc-who"><option value="held">all runs, finished or not</option>'
          + '<option value="here">only runs that got there</option></select></label>' : '')
        + '<button class="btn" id="mc-tails" title="Show p1, p5, p95 and p99" aria-pressed="false">Tails</button>'
        + '<button class="btn" id="mc-reset" hidden>Show all runs</button></div>'
        + '<p class="mc-summary" id="mc-population" role="status" hidden></p>'
        + '<div id="mc-picks"></div>'
        + `<div class="mc-follow"><p class="mc-summary" id="mc-selection" role="status"${noSpread ? ' hidden' : ''}></p>`
        + '<span id="mc-replay-scope" hidden></span>'
        + '<button class="btn" id="mc-open-run" aria-describedby="mc-replay-scope" title="Watch a run step by step">Open a run</button></div>'
        + '<div id="mc-stats-scope" hidden></div>'
        + '<div class="mc-table-wrap"><table id="mc-outcomes" aria-describedby="mc-stats-scope"><thead>'
        + '<tr class="mc-groups"><td colspan="2"></td><th colspan="2">Estimate</th><th colspan="6" id="mc-spread">Spread</th></tr>'
        + '<tr><th>Node</th><th id="mc-count">All runs</th><th>mean</th>'
        + '<th title="Where the true mean lies, 95% of the time. More runs narrow it.">95% interval</th>'
        + '<th title="Standard deviation: the typical distance of one run from the mean">sd</th><th>min</th>'
        + [1, 5, 10, 50, 90, 95, 99].map(p => `<th data-p="${p}"${[10, 50, 90].includes(p) ? '' : ' class="mc-tail"'}>p${p}</th>`).join('')
        + '<th>max</th></tr></thead><tbody>';
      html += '</tbody></table></div>';
      // More runs, and about how many it takes. Pointless when chance plays no part.
      if (res.drew) {
        const full = res.runs >= MC_MOST_RUNS;
        html += '<div class="mc-bands-head"><b>More runs</b> Full batch</div><div class="mc-section-row mc-more">'
          + '<label>Know <select id="mc-more-what"></select></label><label>within ± <input type="number" id="mc-more-within" min="0" step="any"></label>'
          + '<output id="mc-more-need"></output>'
          + `<span class="mc-more-add"><input type="number" id="mc-more-runs" value="${Math.min(100, MC_MOST_RUNS - res.runs)}" min="1" max="${MC_MOST_RUNS - res.runs}" aria-label="Runs to add"${full ? ' disabled' : ''}>`
          + `<button class="btn" id="mc-add" title="${full ? `${MC_MOST_RUNS} runs is the most a batch holds` : 'Keep these runs and play new ones on the same setup'}"${full ? ' disabled' : ''}>Add runs</button></span></div>`;
      }
      // Faucets minus sinks per resource, run by run: is it piling up?
      if (res.flows && res.flows.length) {
        html += '<div id="mc-net"><p class="mc-summary"><b>Net per step</b> (faucets minus sinks, see the Flows panel)'
          + '<br><span style="color:var(--text-dim)">Mean and 95% interval across runs. '
          + '* marks a net clearly above or below 0.</span></p>'
          + '<div class="mc-table-wrap"><table><thead><tr><th>Resource</th><th>net per step</th><th>verdict</th></tr></thead><tbody>';
        for (const f of res.flows) {
          const verdict = f.sign > 0 ? 'inflating' : f.sign < 0 ? 'deflating' : 'could be either';
          html += `<tr><td>${this._resourceHtml(f)}</td>`
            + `<td>${this._esc(fmtDiff(f))}</td><td>${verdict}</td></tr>`;
        }
        html += '</tbody></table></div></div>';
      }
      // Spread over time: one node's 50% and 80% bands, median and mean at each
      // sampled step. Left out when every run is identical (nothing spreads)
      // or the batch was too big to record bands.
      const banded = noSpread ? [] : res.nodes.filter(n => n.bands);
      if (banded.length) {
        const first = banded.find(n => n.p90 > n.p10) || banded.find(n => n.apart) || banded[0];
        html += '<div class="mc-bands"><div class="mc-bands-head"><b>Spread over time</b>'
          + '<label>Node <select id="mc-bands-node">'
          + banded.map(n => `<option value="${this._esc(n.id)}"${n === first ? ' selected' : ''}>${this._esc(n.label || n.type)}</option>`).join('')
          + '</select></label><output id="mc-band-reading"></output></div><div id="mc-bands-chart"></div>'
          + '<p class="mc-bands-key"></p></div>';
      }
      html += '<p class="mc-actions"><button class="btn" id="mc-export-raw">'
        + '<i class="fa-solid fa-download" aria-hidden="true"></i> Export all runs (CSV)</button> '
        + '<button class="btn" id="mc-export-picked" hidden><i class="fa-solid fa-download" aria-hidden="true"></i> <span></span></button></p>';
      out.innerHTML = html;
      document.getElementById('mc-export-raw')
        .addEventListener('click', () => this._exportMCRaw());
      this._bindCohorts(out, res, base, view);
      if (res.drew) this._bindMore(res, view);
      this._markMCStale();
    } catch (e) {
      this._mcCancelled(out, e);
    } finally {
      this._mcBusy = false;
      this._mcSetRunning(false);
    }
  }

  // Focus goes from Add runs to Cancel and back: an Enter held down must not press either again.
  _onePress(e) {
    if (e.repeat && e.key === 'Enter') e.preventDefault();
  }

  // How close to the true mean is close enough, and about how many more runs that takes.
  // It sets the number to add, and never adds or stops by itself: stopping the moment a
  // result looks good would favor lucky ones.
  _bindMore(res, view) {
    const $ = id => document.getElementById(id), what = $('mc-more-what'), within = $('mc-more-within'), add = $('mc-more-runs'), room = MC_MOST_RUNS - res.runs;
    const metrics = sensitivityRows(res, res.maxSteps), values = i => metrics[i].of(res);
    what.replaceChildren(...metrics.map((m, i) => new Option(m.label, i)));
    const now = () => { const s = metrics[what.value].stat(res); return Math.max(s.mean - s.lo, s.hi - s.mean); };
    // Start from a round number about half as far as now.
    const aim = () => { within.value = (metrics[what.value].needs(res, 1) !== null && runsFor(now(), res.runs)?.target) || ''; };
    const show = () => {
      const m = metrics[what.value], total = m.needs(res, Number(within.value)), s = this.engine._stats(values(what.value));
      const left = total === null ? 0 : total - res.runs, step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, left))) - 1), about = left > 0 ? Math.ceil(left / step) * step : 0;
      const note = meanReadout(s).note;
      $('mc-more-need').textContent = s.n < 2 ? '1 run, no estimate yet' : m.needs(res, 1) === null ? `same in ${s.n}/${s.n}, no estimate yet` : `now ±${fmtStat(now())}`
        + (total === null ? '' : !about ? ', there already' : `, ${about > 1e9 ? 'over a billion' : `about ${fmtStat(about)}`} more${note ? ` (a guess, ${note})` : ''}${about <= room ? '' : room ? `, room for ${room}` : `, ${MC_MOST_RUNS} is the most`}`);
      if (aimed && room) add.value = Math.min(about || 100, room);
    };
    // Names can repeat, so a measure is known by its name and which one of that name it is.
    const nameOf = i => `${metrics.slice(0, i).filter(m => m.label === metrics[i].label).length} ${metrics[i].label}`;
    const varied = metrics.findIndex((m, i) => values(i).some((v, _, all) => v !== all[0]));
    // One that was only the opening pick, with nothing to tell yet, is picked again.
    const was = view?.picked || view?.within ? metrics.findIndex((m, i) => nameOf(i) === view.what) : -1;
    what.value = was >= 0 ? was : metrics.findIndex(m => m.label === 'Goal reached (%)') >= 0 ? metrics.findIndex(m => m.label === 'Goal reached (%)') : Math.max(0, varied);
    if (was >= 0 && (view.typed || view.within)) within.value = view.within; else aim();
    // The number to add follows the aim once one is set, until a number is typed.
    let { aimed, picked, typed } = view || {};   // picked: a measure was chosen; typed: a distance was, even an empty one
    if (view?.more && room) add.value = Math.min(view.more, room);
    what.onchange = () => { aimed = picked = true; typed = false; aim(); show(); };
    within.oninput = () => { aimed = picked = typed = true; show(); };
    add.oninput = () => { aimed = false; };
    $('mc-add').onkeydown = e => this._onePress(e);
    $('mc-add').onclick = () => this._addRuns(() => ({ ...this._mcView(), aimed, picked, typed, what: nameOf(Number(what.value)), within: within.value, more: add.value }));
    show();
  }

  // The outcomes table at one moment: each run's ending, or a sampled step. After a
  // goal, a step mixes runs that are there with finished ones holding their last
  // value, so it says how many of each, and `here` counts only the first.
  // A mark is a range of one node's values at one moment (SimEngine.runsIn), and the
  // runs inside every mark are the selection. A mark keeps the moment it was made at,
  // so the same runs stay selected at another step or in the other count, even where
  // none of them show, and removing one mark leaves the others as they were.
  // `view` is what was on screen before runs were added (_mcView): the same ranges are
  // read again over all the runs, wherever the step is still recorded.
  _bindCohorts(out, res, base, view) {
    const table = out.querySelector('#mc-outcomes');
    const step = out.querySelector('#mc-at');
    const who = out.querySelector('#mc-who');
    const status = out.querySelector('#mc-selection');
    const reset = out.querySelector('#mc-reset');
    const node = out.querySelector('#mc-bands-node');
    const picks = out.querySelector('#mc-picks');
    const save = out.querySelector('#mc-export-picked'), open = out.querySelector('#mc-open-run');
    const nameOf = n => n.label || n.type;
    const share = (n, of) => `${n}/${of}` + (of ? ` ${fmtStat(n / of * 100)}%` : '');
    const whole = [res.endStep && 'Time to goal', res.marks.length && 'Milestones', out.querySelector('#mc-net') && 'Net per step'].filter(Boolean);
    let marks = [], picked = null, shifted = false, update;   // picked: the selected trials, null with no marks
    const onlyHere = () => who?.value === 'here';
    const draw = () => {
      if (!node) return;
      const chart = out.querySelector('#mc-bands-chart'), n = res.nodes.find(n => n.id === node.value);
      const of = xs => (picked ? picked.map(i => xs[i]) : xs);
      const bands = picked || onlyHere() ? SimEngine.seriesBands(n.bands.steps, of(n.series), onlyHere() ? of(res.endAt) : null) : n.bands;
      // Keep the end of measured support in the SVG label. This readout is about the
      // table's sample, even if the fan stops before that sample. Final is not a step.
      const sample = step.selectedIndex - 1, reading = out.querySelector('#mc-band-reading');
      const subject = picked ? `${picked.length} selected` : `${res.runs} runs`;
      const size = bands.n[sample];
      reading.textContent = sample < 0 ? `By step · ${subject}`
        : `Step ${step.value} · ${size}/${subject} · ${size ? 'mean ' + fmtStat(bands.mean[sample]) : 'no readings'}`;
      let cut = false;
      if (picked && !picked.length) chart.innerHTML = '<p class="mc-empty">No runs selected.</p>';
      else cut = this._drawBands(chart, { ...n, bands }, onlyHere(), !!picked, sample);
      // The 80% band needs tailRuns(0.9) runs: say from where on it has fewer.
      const need = tailRuns(0.9), few = bands.n.findIndex(c => c && c < need);
      const notes = [!res.drew || few < 0 ? '' : few ? `under ${need} runs from step ${bands.steps[few]}` : `${bands.n[0]} run${bands.n[0] === 1 ? '' : 's'}, needs ${need}`, cut ? 'interval cut at the edge' : '',
        !who ? '' : onlyHere() ? 'only runs that got to each step' : 'finished runs hold their last value'].filter(Boolean);
      out.querySelector('.mc-bands-key').innerHTML = [['inner', 'middle 50%'], ['band', 'middle 80% of runs'], ['median', 'median'], ['mean', 'mean'],
        ...(picked || !res.drew ? [] : [['sure', 'its 95% interval']])].map(([k, text]) => `<span class="mc-key-${k}"></span>${text}`).join('')
        + `<span id="mc-bands-who">${notes.join(', ')}</span>`;
    };
    const listMarks = () => {
      picks.innerHTML = marks.map((m, i) => {
        const name = this._esc(`${nameOf(res.nodes[m.row])} ${m.when}`);
        const end = (key, text, open) => `<label>${text} <input type="number" step="any" data-end="${key}" placeholder="${open}"`
          + ` value="${Number.isFinite(m[key]) ? m[key] : ''}" aria-label="${name}, ${text.toLowerCase()}"></label>`;
        return `<div class="mc-pick" data-mark="${i}"><span><b>${this._esc(nameOf(res.nodes[m.row]))}</b> ${m.when}</span>`
          + `<span class="mc-pick-range">${end('lo', 'From', 'lowest')}${end('hi', 'To', 'highest')}</span><output></output>`
          + `<button class="btn" aria-label="Remove ${name}" title="Remove"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>`;
      }).join('');
    };
    picks.onchange = event => {
      const box = event.target, key = box.dataset.end, m = marks[box.closest('.mc-pick').dataset.mark];
      if (box.validity.badInput) box.value = Number.isFinite(m[key]) ? m[key] : '';
      else m[key] = box.value !== '' ? Number(box.value) : key === 'lo' ? -Infinity : Infinity;
      update();
    };
    picks.onclick = event => {
      const x = event.target.closest('button');
      if (!x) return;
      marks.splice(x.closest('.mc-pick').dataset.mark, 1);
      listMarks(); update();
      (picks.querySelector('button') || step || table.querySelector('button:enabled'))?.focus();
    };
    const inspect = this._bindBinReader(out, res, table, node);
    const render = () => {
      const k = step ? step.selectedIndex - 1 : -1, final = k < 0, at = final ? null : Number(step.value);
      const live = !final && onlyHere(), when = final ? 'at the end' : `at step ${at}`;
      const { here, ending, over } = SimEngine.runsAt(res.endAt, final ? 0 : at);
      const counted = live ? here : res.endAt.map((_, i) => i);
      const people = out.querySelector('#mc-population');
      people.hidden = !who;
      people.textContent = final ? 'One ending per run, whenever it came.'
        : (here.length ? `${here.length} of ${res.runs} runs got to step ${at}, and ${ending.length || 'none'} ended there.` : `No run got to step ${at}.`)
          + (over.length ? ` Already ended and ${onlyHere() ? 'left out' : 'counted with their last value'}: ${over.length}.` : '');
      out.querySelector('#mc-count').textContent = counted.length === res.runs ? 'All runs' : `${counted.length} run${counted.length === 1 ? '' : 's'}`;
      const bins = 14;
      const columns = res.nodes.map(n => {
        const values = final ? n.samples : SimEngine.seriesColumn(n.series, k);
        const { groups = [], counts } = SimEngine.histogram(counted.map(i => values[i]), bins, true);
        return { values, groups: groups.map(g => g.map(i => counted[i])), peak: Math.max(0, ...counts) };
      });
      table.tBodies[0].innerHTML = res.nodes.map((n, row) => {
        const { groups, peak } = columns[row];
        const bars = groups.map((ids, bin) => (!ids.length ? '<span class="mc-bar"></span>'
          : `<button class="mc-bar" data-bin="${bin}" aria-pressed="false" ${peak === counted.length ? 'disabled' : ''}></button>`)).join('');
        return `<tr><td>${this._esc(nameOf(n))}</td><td class="mc-hist-cell"><div class="mc-hist">${bars}</div></td></tr>`;
      }).join('');
      const tails = out.querySelector('#mc-tails');
      const showTails = () => {
        tails.setAttribute('aria-pressed', String(!!this._mcTails));
        table.classList.toggle('mc-with-tails', !!this._mcTails);
        out.querySelector('#mc-spread').colSpan = this._mcTails ? 10 : 6;
      };
      tails.onclick = () => { this._mcTails = !this._mcTails; showTails(); };
      showTails();
      const markHere = row => marks.find(m => m.row === row && m.k === k);

      update = () => {
        picked = marks.length ? SimEngine.runsIn(marks, res.runs) : null;
        const chosen = new Set(picked), there = picked ? counted.filter(i => chosen.has(i)) : counted;
        const rest = picked ? counted.filter(i => !chosen.has(i)) : [];
        reset.hidden = !picked;
        open.disabled = !!picked && !picked.length;
        // Bars show all counted trials. A mark narrows the statistics, not the
        // population eligible for a different mark. Replay follows IDs, not bins.
        const statsScope = out.querySelector('#mc-stats-scope');
        statsScope.hidden = !picked;
        statsScope.textContent = picked ? `Bars: ${counted.length} runs · Statistics: ${there.length} of ${picked.length} selected` : '';
        const replay = out.querySelector('#mc-replay-scope');
        const replayCount = picked ? picked.length : res.runs;
        const earlier = final ? 0 : !picked ? over.length
          : picked.filter(i => res.endAt[i] != null && res.endAt[i] < at).length;
        replay.hidden = !earlier;
        replay.textContent = earlier ? `Replay: ${replayCount} ${picked ? 'selected' : 'runs'} · ${earlier} ended before step ${at}` : '';
        save.hidden = !picked?.length;
        // Only the words: replacing a pressed icon would swallow the click.
        save.lastChild.textContent = save.hidden ? '' : `Export ${picked.length} selected (CSV)`;
        picks.querySelectorAll('output').forEach((o, i) => { o.textContent = share(SimEngine.runsIn([marks[i]], res.runs).length, marks[i].ids.length); });
        status.textContent = !picked ? 'Select a bar to follow those runs across nodes and steps. Hold Shift for a range.'
          : `Selected ${share(picked.length, res.runs)}, rest ${share(res.runs - picked.length, res.runs)}.`
            + (live && over.length ? ` Got to step ${at}: selected ${there.length}/${picked.length}, rest ${rest.length}/${res.runs - picked.length}.` : '')
            + (whole.length ? ` Still all runs: ${whole.join(', ')}.` : '');
        table.classList.toggle('mc-picking', !!picked);
        table.querySelectorAll('button[data-bin]').forEach(bar => {
          const row = bar.closest('tr').sectionRowIndex, { groups, values, peak } = columns[row], ids = groups[bar.dataset.bin];
          const inside = picked ? ids.filter(i => chosen.has(i)).length : 0, [lo, hi] = this._mcRange(ids, values), m = markHere(row);
          const h = Math.max(8, Math.round(ids.length / peak * 100));
          bar.dataset.span = lo === hi ? 'Value' : 'Range';
          bar.style.setProperty('--bar', h + '%');
          bar.style.setProperty('--in', (inside && Math.max(6, Math.round(h * inside / ids.length))) + '%');
          bar.title = `${nameOf(res.nodes[row])}: ${lo === hi ? lo : `${lo} to ${hi}`} ${when}, ${ids.length} of ${counted.length} runs (${fmtStat(ids.length / counted.length * 100)}%)`
            + (picked ? `, ${inside} selected` : '');
          bar.setAttribute('aria-label', bar.title);
          bar.setAttribute('aria-pressed', String(!!m && m.live === live && lo >= m.lo && hi <= m.hi));
        });
        // A percentile with too few runs past it to be bounded says how many it has.
        table.querySelectorAll('th[data-p]').forEach(th => {
          const need = tailRuns(th.dataset.p / 100), few = res.drew && there.length > 0 && there.length < need;
          th.classList.toggle('mc-few', few);
          th.title = few ? `${there.length} runs are too few to be sure of p${th.dataset.p}. It takes at least ${need}.` : '';
          th.innerHTML = `p${th.dataset.p}` + (few ? `<small>${there.length}/${need}</small>` : '');
        });
        columns.forEach(({ values }, row) => {
          const tr = table.tBodies[0].rows[row];
          while (tr.cells.length > 2) tr.deleteCell(2);
          const statsOf = ids => (ids.length ? this.engine._stats(ids.map(i => values[i])) : null);
          const stats = final && !picked ? res.nodes[row] : statsOf(there), others = statsOf(rest);
          const mean = tr.insertCell();
          mean.textContent = stats ? fmtStat(stats.mean) : 'no runs';
          if (others) {
            const note = document.createElement('small');
            note.className = 'mc-rest-mean';
            note.textContent = 'rest ' + fmtStat(others.mean);
            mean.appendChild(note);
          }
          const ci = tr.insertCell();
          ci.className = 'mc-ci';
          const { text, note } = !stats ? { text: '' } : picked ? { text: 'n/a' } : meanReadout(stats, res.drew);
          ci.textContent = text;
          ci.title = /^same/.test(text) ? `No run differed. Up to ${unseenRate(stats.n)}% of runs still could (95% sure).` : '';
          if (note) {
            const few = document.createElement('small');
            few.className = 'mc-few';
            few.textContent = note;
            few.title = 'Few runs decide this mean and its interval. More runs will move both.';
            ci.appendChild(few);
          }
          for (const key of ['sd', 'min', 'p1', 'p5', 'p10', 'p50', 'p90', 'p95', 'p99', 'max']) {
            const cell = tr.insertCell();
            cell.textContent = stats ? fmtStat(stats[key]) : '';
            if (/^p(1|5|95|99)$/.test(key)) cell.className = 'mc-tail';
          }
        });
        inspect();
        draw();
      };
      // One mark per node and moment: another bar there moves it, Shift stretches it,
      // the same bar again drops it. A bar anywhere else adds a mark.
      // Firefox leaves Shift out of a click made with the keyboard (detail 0).
      table.onkeydown = event => { shifted = event.shiftKey && (event.key === 'Enter' || event.key === ' '); };
      table.onclick = event => {
        const bar = event.target.closest('button[data-bin]');
        if (!bar || bar.disabled) return;
        out.querySelector('#mc-lost')?.remove();
        const row = bar.closest('tr').sectionRowIndex, { groups, values } = columns[row], old = markHere(row);
        const [lo, hi] = this._mcRange(groups[bar.dataset.bin], values);
        const same = old && old.live === live && old.lo === lo && old.hi === hi;
        const stretch = event.shiftKey || (!event.detail && shifted);
        shifted = false;
        // Stretching keeps the runs the mark was made over, whatever Count says now.
        const mark = stretch && old ? { ...old, lo: Math.min(lo, old.lo), hi: Math.max(hi, old.hi) }
          : { row, k, live, when: live ? `${when}, only runs that got there` : when, ids: counted, values, lo, hi };
        if (!old) marks.push(mark);
        else if (same && !stretch) marks = marks.filter(m => m !== old);
        else marks[marks.indexOf(old)] = mark;
        listMarks(); update();
      };
      update();
    };
    reset.onclick = () => { marks = []; listMarks(); update(); (step || table.querySelector('button:enabled'))?.focus(); };
    save.onclick = () => this._exportTrials(res, picked);
    open.onclick = () => this._openRun(base, res, picked || res.endAt.map((_, i) => i), step?.value ? Number(step.value) : null);
    if (step) step.onchange = render;
    if (who) who.onchange = render;
    if (node) node.onchange = () => { inspect(true); draw(); };
    const steps = res.nodes[0].bands?.steps || [];
    this._mcView = () => ({ at: step?.value, who: who?.value, node: node?.value, marks: marks.map(m => ({ ...m, at: steps[m.k] })) });
    if (view) {
      for (const [el, v] of [[step, view.at], [who, view.who], [node, view.node]]) if (el && [...el.options].some(o => o.value === v)) el.value = v;
      // A larger batch can record fewer steps. A range made at one that is gone cannot be
      // read again, and the others alone would be a different set of runs.
      const gone = [...new Set([...view.marks.map(m => m.at), view.at ? Number(view.at) : undefined])].filter(t => t !== undefined && !steps.includes(t)).sort((a, b) => a - b);
      const cleared = view.marks.some(m => gone.includes(m.at));
      if (gone.length) picks.insertAdjacentHTML('beforebegin', `<p class="mc-stale-badge" id="mc-lost">With ${res.runs} runs, ${gone.length > 1 ? `steps ${gone.slice(0, -1).join(', ')} and ${gone.at(-1)} are` : `step ${gone[0]} is`} no longer recorded.${cleared ? ' The selection was cleared.' : ''}</p>`);
      marks = cleared ? [] : view.marks.map(m => ({ ...m, k: m.k < 0 ? m.k : steps.indexOf(m.at) })).map(m => ({ ...m,
        values: m.k < 0 ? res.nodes[m.row].samples : SimEngine.seriesColumn(res.nodes[m.row].series, m.k),
        ids: m.live ? SimEngine.runsAt(res.endAt, m.at).here : res.endAt.map((_, i) => i) }));
      listMarks();
    }
    render();
  }

  // Inspect the actual table controls, never a second histogram. The range skips
  // empty bins; switching nodes or moving the cursor cannot change cohort IDs.
  _bindBinReader(out, res, table, fanNode) {
    const panel = out.querySelector('#mc-reading'), summary = panel.querySelector('summary');
    const menu = panel.querySelector('#mc-bin-node'), slider = panel.querySelector('#mc-bin-range');
    const value = panel.querySelector('#mc-bin-value'), action = panel.querySelector('#mc-bin-mark');
    menu.replaceChildren(...res.nodes.map(n => new Option(n.label || n.type, n.id)));
    const initial = res.nodes.find(n => n.min !== n.max) || res.nodes[0];
    menu.value = fanNode?.value ?? initial.id;
    // The expanded view uses the exact heights and empty bins from the table.
    // Its range steps through populated bins only; the plot retains all gaps.
    const profile = panel.querySelector('#mc-profile');
    let current;
    const read = (sync = false, moving = false) => {
      if (sync && fanNode) menu.value = fanNode.value;
      const row = table.tBodies[0].rows[menu.selectedIndex];
      const bars = row.querySelectorAll('button[data-bin]');
      summary.textContent = 'Inspect distribution · ' + menu.selectedOptions[0].text;
      summary.title = panel.open ? 'Close distribution' : summary.textContent;
      if (panel.open) summary.setAttribute('aria-label', 'Close distribution');
      else summary.removeAttribute('aria-label');
      slider.max = String(Math.max(0, bars.length - 1));
      slider.disabled = bars.length < 2;
      current?.classList.remove('mc-inspected');
      current = bars[Number(slider.value)];
      if (panel.open) {
        current?.classList.add('mc-inspected');
        if (!moving) {
          profile.classList.toggle('mc-picking', table.classList.contains('mc-picking'));
          profile.replaceChildren(...Array.from(row.querySelectorAll('.mc-bar'), bar => {
            const mark = document.createElement('span');
            mark.className = 'mc-bar';
            mark.style.cssText = bar.style.cssText;
            return mark;
          }));
        }
        for (const mark of profile.children) mark.classList.remove('mc-inspected');
        if (current) profile.children[current.dataset.bin]?.classList.add('mc-inspected');
      }
      value.textContent = current?.title || 'No runs at this step';
      if (current) {
        const name = menu.selectedOptions[0].text;
        const label = current.dataset.span + ': ' + current.title.slice(name.length + 2);
        value.textContent = label;
      }
      slider.setAttribute('aria-valuetext', current?.title || value.textContent);
      action.disabled = !current || current.disabled;
      action.textContent = current?.getAttribute('aria-pressed') === 'true' ? 'Toggle bar' : 'Select bar';
    };
    slider.value = '0';
    slider.oninput = () => read(false, true);
    const point = e => {
      const box = profile.getBoundingClientRect();
      const bin = Math.floor((e.clientX - box.left) / box.width * profile.children.length);
      const row = table.tBodies[0].rows[menu.selectedIndex];
      const index = [...row.querySelectorAll('button[data-bin]')].findIndex(b => Number(b.dataset.bin) === bin);
      if (index < 0 || index === Number(slider.value)) return;
      slider.value = String(index);
      read(false, true);
    };
    profile.onpointermove = profile.onpointerdown = point;
    panel.ontoggle = () => read();
    menu.onchange = () => {
      slider.value = '0';
      if (fanNode) {
        fanNode.value = menu.value;
        fanNode.onchange();
      } else read();
    };
    action.onkeydown = e => this._onePress(e);
    action.onclick = () => current?.click();
    return read;
  }

  _mcRange(ids, values) {
    const samples = ids.map(i => values[i]);
    return [Math.min(...samples), Math.max(...samples)];
  }

  // A resource's swatch and name. Hex only: the color comes from the loaded diagram.
  _resourceHtml(f) {
    const sw = /^#[0-9a-f]{3,8}$/i.test(f.color) ? `<span class="fs-swatch" style="background:${f.color}" title="${f.color}"></span>` : '';
    return sw + this._esc(resourceLabel(f));
  }

  // Share of all runs that had reached the goal by each step: a rising
  // staircase that stops below 100% when some runs never got there.
  _goalCurve(res) {
    const W = 520, H = 120, L = 44, R = 8, T = 8, B = 20, last = res.maxSteps;
    const x = st => L + (st / last) * (W - L - R);
    const y = f => T + (1 - f) * (H - T - B);
    let d = `M${x(0).toFixed(1)},${y(0).toFixed(1)}`;
    res.endSteps.forEach((st, i) => {
      d += ` L${x(st).toFixed(1)},${y(i / res.runs).toFixed(1)} L${x(st).toFixed(1)},${y((i + 1) / res.runs).toFixed(1)}`;
    });
    d += ` L${x(last).toFixed(1)},${y(res.endSteps.length / res.runs).toFixed(1)}`;
    const label = `Share of runs that reached the goal by each step, up to ${fmtStat(res.endedRate * 100)}% at step ${last}.`;
    return `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${this._esc(label)}">`
      + `<title>${this._esc(label)}</title>`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + `<path class="mc-band-median" d="${d}"/>`
      + `<text class="mc-band-tick" x="${L - 6}" y="${T + 8}" text-anchor="end">100%</text>`
      + `<text class="mc-band-tick" x="${L - 6}" y="${H - B}" text-anchor="end">0%</text>`
      + `<text class="mc-band-tick" x="${L}" y="${H - 5}">step 0</text>`
      + `<text class="mc-band-tick" x="${W - R}" y="${H - 5}" text-anchor="end">${last}</text>`
      + '</svg>';
  }

  // A fan chart of one node's batch bands: where the middle 50% and 80% of runs are,
  // the median, and a dashed mean inside its own 95% interval, against the sampled
  // steps. Hand-picked runs have no such interval: they are not a random sample.
  // Returns whether the interval ran off the chart.
  _drawBands(el, n, onlyHere = false, picked = false, sample = -1) {
    if (!el || !n || !n.bands) return;
    // Runs only ever leave, so steps nobody got to are all at the far end: the lines
    // stop where the last run does, and the axis still spans the batch.
    const until = n.bands.mean.findIndex(v => v == null), cut = xs => (until < 0 ? xs : xs.slice(0, until));
    const b = Object.fromEntries(Object.entries(n.bands).map(([q, xs]) => [q, cut(xs)])), W = 520, H = 160, L = 44, R = 8, T = 8, B = 20;
    // The interval of a few runs can be far wider than they are, so it is cut at the edge there.
    const wide = xs => (picked ? [] : xs.filter((_, k) => b.n[k] >= tailRuns(0.9))), runs = picked ? 'selected runs' : 'runs';
    const lo = Math.min(...b.p10, ...b.mean, ...wide(b.lo)), hi = Math.max(...b.p90, ...b.mean, ...wide(b.hi));
    const span = hi - lo || 1, last = n.bands.steps[n.bands.steps.length - 1] || 1;
    const x = st => L + (st / last) * (W - L - R);
    const y = v => T + (1 - (v - lo) / span) * (H - T - B);
    const line = arr => arr.map((v, k) => `${k ? 'L' : 'M'}${x(b.steps[k]).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const area = (from, to) => line(to) + ' ' + from.map((v, k) => [k, v]).reverse()
      .map(([k, v]) => `L${x(b.steps[k]).toFixed(1)},${y(v).toFixed(1)}`).join(' ') + ' Z';
    const inside = v => Math.max(lo, Math.min(hi, v));
    const tick = v => fmtStat(Math.abs(v) < 1 ? Number(v.toPrecision(2)) : v);   // the margin fits six characters
    const k = b.steps.length - 1;
    const label = `${n.label || n.type}: at step ${b.steps[k]} the middle 80% of ${onlyHere ? `the ${b.n[k]} ${runs} that got there` : runs} lie between `
      + `${fmtStat(b.p10[k])} and ${fmtStat(b.p90[k])}, the middle 50% between ${fmtStat(b.p25[k])} and ${fmtStat(b.p75[k])}, `
      + `median ${fmtStat(b.p50[k])}, mean ${fmtStat(b.mean[k])}${picked || b.n[k] < 2 || b.lo[k] === b.hi[k] ? '' : ` (95% interval ${fmtStat(b.lo[k])} to ${fmtStat(b.hi[k])})`}.`;
    el.innerHTML = `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${this._esc(label)}">`
      + `<title>${this._esc(label)}</title>`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>`
      + (k ? `<path class="mc-band-area" d="${area(b.p10, b.p90)}"/><path class="mc-band-inner" d="${area(b.p25, b.p75)}"/>`
        + (picked ? '' : `<path class="mc-band-sure" d="${area(b.lo.map(inside), b.hi.map(inside))}"/>`)
        + `<path class="mc-band-mean" d="${line(b.mean)}"/>`
        + `<path class="mc-band-median" d="${line(b.p50)}"/>`
        // Every run was over by the second sample: one moment, so a bar and a dot.
        : `<line class="mc-band-median" x1="${x(b.steps[0])}" y1="${y(b.p10[0]).toFixed(1)}" x2="${x(b.steps[0])}" y2="${y(b.p90[0]).toFixed(1)}"/>`
          + `<circle cx="${x(b.steps[0])}" cy="${y(b.p50[0]).toFixed(1)}" r="4" fill="var(--accent)"/>`)
      + (sample < 0 ? '' : `<line class="mc-sample-marker" stroke="currentColor" x1="${x(n.bands.steps[sample])}" x2="${x(n.bands.steps[sample])}" y1="${T}" y2="${H - B}"/>`)
      + `<text class="mc-band-tick" x="${L - 6}" y="${T + 8}" text-anchor="end">${tick(hi)}</text>`
      + `<text class="mc-band-tick" x="${L - 6}" y="${H - B}" text-anchor="end">${tick(lo)}</text>`
      + `<text class="mc-band-tick" x="${L}" y="${H - 5}">step 0</text>`
      + `<text class="mc-band-tick" x="${W - R}" y="${H - 5}" text-anchor="end">${last}</text>`
      + '</svg>';
    return !picked && b.lo.some((v, k) => v < lo || b.hi[k] > hi);
  }

  // One row per run, one column per tracked node's final value — ready for
  // R / pandas / a spreadsheet. The on-screen stats are derived from this.
  _exportMCRaw() {
    const res = this._mcLast;
    if (!res) return;
    const header = ['run', ...res.nodes.map(n => this._csvCell(n.label || n.type))];
    const lines = [header.join(',')];
    for (let r = 0; r < res.runs; r++) {
      lines.push([r + 1, ...res.nodes.map(n => n.samples[r] ?? '')].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: this._exportFilename('mc.csv', this._mcKept?.base.meta.name),
    });
    a.click();
  }

  // The selected runs at every sampled step (SimEngine.trialRows). Run numbers match
  // the full export's.
  _exportTrials(res, ids) {
    const lines = SimEngine.trialRows(res, ids).map(r => r.map(c => this._csvCell(c)).join(','));
    Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: this._exportFilename('mc-selected.csv', this._mcKept?.base.meta.name),
    }).click();
  }

  // Keep the aggregate visible, but distinguish cancellation from no movement.
  _sweepCell(a, b, n, col, setting, showMean = false) {
    const x = a.nodes[n], y = b.nodes[n];
    if (!x || !y || x.id !== y.id || !a.seed || a.seed !== b.seed || a.runs !== b.runs
        || a.maxSteps !== b.maxSteps || !a.runs || x.samples?.length !== a.runs
        || y.samples?.length !== a.runs || !x.samples.every(Number.isFinite)
        || !y.samples.every(Number.isFinite)) return '<td>Unavailable</td>';
    const pd = pairedDiff(x.samples, y.samples);
    const [lower, same, higher] = this._sweepGroups(x, y).map(g => g.length);
    const mean = (pd.mean > 0 ? '+' : '') + fmtStat(pd.mean) + (pd.sign ? ' *' : '');
    const label = this._esc(x.label || x.type) + ', ' + this._esc(setting);
    const counts = lower + ' lower, ' + same + ' same, ' + higher + ' higher';
    if (showMean) {
      const final = fmtStat(y.mean);
      return `<td title="95% interval ${fmtStat(y.lo)} to ${fmtStat(y.hi)}"><button class="sweep-peek" data-row="${n}" data-col="${col}"
        aria-label="${label}: final mean ${final}, ${counts} vs first setting. Inspect runs">${final} · ${lower + higher}/${a.runs}</button></td>`;
    }
    const split = [lower && '↓ ' + lower, higher && '↑ ' + higher].filter(Boolean).join('  ');
    return `<td><button class="sweep-pair" data-row="${n}" data-col="${col}" data-split="${split || 'all same'}"
      aria-label="${label}: mean change at end ${mean}, ${counts}. Inspect runs"
      title="95% interval ${fmtStat(pd.lo)} to ${fmtStat(pd.hi)} · Final values: ${counts}">${mean}</button></td>`;
  }

  _sweepGroups(x, y) {
    const groups = [[], [], []];
    x.samples.forEach((v, i) => groups[sameReading(v, y.samples[i]) ? 1 : y.samples[i] < v ? 0 : 2].push(i));
    return groups;
  }

  _bindSweepPairs(out, { base, key: sourceKey }, { name, values, results }) {
    const panel = document.createElement('section');
    panel.className = 'sweep-detail';
    panel.hidden = true;
    const directions = ['Lower', 'Same', 'Higher'];
    let origin, scroll, selected, cursor, generation = 0;
    const close = () => {
      generation++;
      panel.hidden = true;
      panel.replaceChildren();
      origin.focus({ preventScroll: true });
      for (const [el, top, left] of scroll) { el.scrollTop = top; el.scrollLeft = left; }
    };
    for (const button of out.querySelectorAll('.sweep-pair, .sweep-peek')) button.onclick = () => {
      if (origin && !panel.hidden) close();
      const n = +button.dataset.row, col = +button.dataset.col;
      const pair = [results[0], results[col]], settings = [values[0], values[col]];
      const [x, y] = pair.map(r => r.nodes[n]), groups = this._sweepGroups(x, y);
      const pd = pairedDiff(x.samples, y.samples);
      // A reading can put the same pair in a different group and position.
      // Follow the batch index, only within this sweep and settings pair.
      if (origin?.dataset.col !== button.dataset.col) cursor = null;
      const group = cursor ? groups.findIndex(g => g.includes(cursor.index)) : -1;
      selected = group >= 0 ? { group, offset: groups[group].indexOf(cursor.index) }
        : { group: groups[0].length ? 0 : groups[2].length ? 2 : 1, offset: 0 };
      origin = button;
      scroll = [];
      for (let el = button.parentElement; el; el = el.parentElement) scroll.push([el, el.scrollTop, el.scrollLeft]);
      button.closest('.mc-table-wrap').before(panel);
      panel.hidden = false;
      panel.innerHTML = `<div><button class="btn sweep-back">← Sweep</button>
        <span class="sweep-stale">Model differs</span>
        <strong>${this._esc(x.label || x.type)} · ${this._esc(name)} ${settings.join(' → ')}</strong>
        <span>Final mean Δ ${fmtStat(pd.mean)} · 95% interval ${fmtStat(pd.lo)} to ${fmtStat(pd.hi)}</span></div>
        <div role="group" aria-label="Runs by final value"><span>Final values</span>
        ${groups.map((g,k) => `<button class="btn sweep-group" ${g.length ? '' : 'disabled'}>${directions[k]} ${g.length}</button>`).join('')}
        <span>${pair[0].runs} runs · same seed</span></div>
        <div><button class="btn prev" aria-label="Previous run">‹</button>
        <strong class="run"></strong><button class="btn next" aria-label="Next run">›</button>
        <span class="final"></span>
        <button class="btn sweep-find" hidden>Find a split</button>
        <span class="sweep-progress" role="status"></span></div><div class="trace" role="status"></div>`;
      const get = s => panel.querySelector(s);
      get('.sweep-back').onclick = close;
      const buttons = panel.querySelectorAll('.sweep-group');
      // Only retain the search position. A matching endpoint says nothing
      // about intermediate steps, so verify both histories before jumping.
      const find = get('.sweep-find'), note = get('.sweep-progress'), same = groups[1];
      let search, pending;
      const resetSearch = () => {
        pending = search = null;
        find.hidden = selected.group !== 1;
        find.disabled = false;
        find.textContent = 'Find a split';
        note.textContent = '';
      };
      const report = message => {
        pending = null;
        const more = search.checked < same.length;
        find.textContent = more ? 'Continue search' : 'Search complete';
        find.disabled = !more;
        note.textContent = message + ' · ' + search.checked + '/' + same.length + ' checked'
          + (search.hits ? ' · ' + search.hits + ' with a split' : '')
          + (search.short ? ' · ' + search.short + ' with different lengths' : '');
      };
      const stop = () => { if (pending) report('Stopped'); };
      get('.trace').addEventListener('input', stop);
      get('.trace').addEventListener('click', stop);
      find.onclick = async () => {
        if (pending) return stop();
        search ??= { start: selected.offset, checked: 0, short: 0, hits: 0 };
        const ticket = generation, job = pending = {};
        const active = () => pending === job && ticket === generation && panel.isConnected && !panel.hidden && panel.getClientRects().length > 0;
        find.textContent = 'Stop search';
        try {
          const end = Math.min(same.length, search.checked + 8);
          while (search.checked < end) {
            const offset = (search.start + search.checked) % same.length;
            const index = same[offset];
            note.textContent = 'Checking run ' + (index + 1) + ' · ' + search.checked + '/' + same.length + ' checked';
            await new Promise(resolve => requestAnimationFrame(resolve));
            if (!active()) break;
            const result = await this._sweepPaths(pair, settings, base, name, x.id, index, active, false);
            if (!active()) break;
            const [a, b] = result.paths;
            const split = a.findIndex((v, t) => t < b.length && !readsSame(v, b[t]));
            search.checked++;
            if (a.length !== b.length) search.short++;
            if (split >= 0) {
              search.hits++;
              selected.offset = offset;
              cursor = { index, step: split };
              report('Run ' + (index + 1) + ' split at step ' + split);
              show(true);
              return;
            }
          }
          if (pending === job) {
            const none = search.hits ? 'No further split' : 'No split on shared steps';
            report(active() ? none : 'Stopped');
          }
        } catch {
          if (pending === job) report('Could not verify this pair. Retry to continue');
        }
      };
      const show = (keepSearch = false) => {
        if (!keepSearch) resetSearch();
        const { group, offset } = selected, runs = groups[group], i = runs[offset];
        buttons.forEach((b,k) => b.setAttribute('aria-pressed', k === group));
        get('.prev').disabled = offset === 0;
        get('.next').disabled = offset === runs.length - 1;
        get('.run').textContent = 'Run ' + (i + 1) + ' · ' + (offset + 1) + '/' + runs.length;
        get('.final').textContent = 'Final ' + x.samples[i] + ' → ' + y.samples[i];
        const ticket = ++generation;
        if (cursor?.index !== i) cursor = { index: i };
        this._sweepReplay(get('.trace'), pair, settings, base, sourceKey, name, x.id, cursor, groups.map(g => g.length), () => generation === ticket);
      };
      buttons.forEach((b,k) => { b.onclick = () => { selected = { group: k, offset: 0 }; show(); }; });
      get('.prev').onclick = () => { selected.offset--; show(); };
      get('.next').onclick = () => { selected.offset++; show(); };
      show();
      out.scrollLeft = 0;
      buttons[selected.group].focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'start', inline: 'nearest' });
    };
  }

  // Only compare shared steps. Rule positions refer to the same active profile
  // in both snapshots; a skipped evaluation is not a decision to wait.
  _sweepMoment(replay) {
    const { diagram, engine } = replay;
    const attempts = engine.playerDecisions.size
      ? diagram.playerRules.map(rule => {
          const d = engine.playerDecisions.get(rule);
          return !d ? '-' : d.attempt ? '1' : '0';
        }).join('')
      : '';
    return { attempts, draw: engine._rng == null ? null : engine._rng >>> 0 };
  }

  _sweepEvents(paths, moments, diagram, id) {
    const end = Math.min(paths[0].length, paths[1].length) - 1;
    const nodeName = key => {
      const node = diagram.nodes.get(key);
      return node?.label || node?.type || key;
    };
    let decision = null, drawStep = null, used = false;
    for (let t = 0; t <= end; t++) {
      const a = moments[0][t], b = moments[1][t];
      if (a.draw !== null && b.draw !== null) {
        if (drawStep === null && a.draw !== b.draw) drawStep = t;
        if (a.draw !== moments[0][0].draw) used = true;
      }
      if (decision || a.attempts === b.attempts) continue;
      for (let j = 0; j < a.attempts.length; j++) {
        const x = a.attempts[j], y = b.attempts[j];
        if (x === y || !y || x === '-' || y === '-') continue;
        const rule = diagram.playerRules[j];
        const label = nodeName(rule.nodeId) + (diagram.playerRules.length > 1 ? ' rule ' + (j + 1) : '');
        decision = { step: t, label: label + (x === '1' ? ': attempt → wait' : ': wait → attempt') };
        break;
      }
    }
    return { reading: nodeName(id), decision, drawStep, drawsMatched: used && drawStep === null };
  }

  _renderSweepMarks(trace, slider, { paths, reading, decision, drawStep, drawsMatched }) {
    const end = Math.min(paths[0].length, paths[1].length) - 1;
    const marks = [];
    const split = paths[0].findIndex((v, t) => t <= end && !readsSame(v, paths[1][t]));
    if (split >= 0) marks.push([split, reading]);
    if (drawStep !== null) marks.push([drawStep, 'Random draw position']);
    if (decision) marks.push([decision.step, decision.label]);
    if (!marks.length && !drawsMatched) return;
    const row = document.createElement('div');
    row.className = 'sweep-marks';
    if (marks.length) row.append('First differences');
    for (const [step, label] of marks.sort((a, b) => a[0] - b[0])) {
      const button = document.createElement('button');
      button.className = 'btn';
      button.textContent = step + ' · ' + label;
      button.setAttribute('aria-label', label + ', jump to step ' + step);
      button.dataset.step = step;
      button.onclick = () => { slider.value = step; slider.oninput(); };
      row.append(button);
    }
    if (drawsMatched) row.append('Random draw positions match through step ' + end);
    trace.append(row);
  }

  _markSweepStep(trace, step) {
    for (const b of trace.querySelectorAll('.sweep-marks button')) {
      b.setAttribute('aria-current', +b.dataset.step === step ? 'step' : 'false');
    }
  }

  async _sweepPaths(pair, settings, base, name, id, i, current, details) {
    const paths = [], snapshots = [], moments = [];
    let diagram;
    let start = performance.now();
    for (const [k,res] of pair.entries()) {
      const json = { ...base, params: { ...base.params, [name]: settings[k] } };
      const replay = new TrialReplay(json, res, i);
      const read = () => replay.diagram.nodes.get(id).chartValue;
      diagram = replay.diagram;
      const path = [read()], play = replay.play();
      const history = details ? [this._sweepMoment(replay)] : [];
      for (;;) {
        const step = play.next();
        if (step.done) {
          if (step.value !== null) throw new Error();
          break;
        }
        path.push(read());
        if (details) history.push(this._sweepMoment(replay));
        if (performance.now() - start > 12) {
          await new Promise(resolve => requestAnimationFrame(resolve));
          if (!current()) return;
          start = performance.now();
        }
      }
      if (!path.every(Number.isFinite)) throw new Error();
      paths.push(path);
      snapshots.push(json);
      moments.push(history);
    }
    return { paths, snapshots, moments, diagram };
  }

  // Recreate only the requested pair from the sweep snapshot, never the editor.
  async _sweepReplay(trace, pair, settings, base, sourceKey, name, id, cursor, counts, current) {
    const i = cursor.index;
    trace.textContent = 'Checking both runs…';
    try {
      const result = await this._sweepPaths(pair, settings, base, name, id, i, current, true);
      if (!current()) return;
      const { paths, snapshots, moments, diagram } = result;
      const last = Math.max(...paths.map(p => p.length)) - 1;
      trace.innerHTML = `<input type="range" aria-label="Pair step" min="0" max="${last}" value="${last}">
        <output></output>`;
      const slider = trace.querySelector('input');
      slider.value = cursor.step ?? last;
      const open = pair.map((res, k) => {
        const button = document.createElement('button');
        button.className = 'btn';
        button.textContent = 'Replay ' + settings[k];
        button.setAttribute('aria-label', 'Replay ' + name + ' = ' + settings[k] + ', run ' + (i + 1));
        button.onclick = () => {
          button.focus({ preventScroll: true });
          this._openRun(snapshots[k], res, res.endAt.map((_, j) => j), +slider.value,
            { index: i, setting: name + ' = ' + settings[k] });
        };
        trace.append(button);
        return button;
      });
      const evidence = {
        origin: 'sweep-reset', name: '', model: base.meta?.name || 'Untitled',
        parameter: name, settings, seed: pair[0].seed, runs: pair[0].runs, run: i + 1,
        horizon: pair[0].maxSteps, ends: paths.map(p => p.length - 1), paths, counts,
        ...this._sweepEvents(paths, moments, diagram, id)
      };
      const keep = document.createElement('button'), token = {};
      keep.className = 'btn sweep-keep';
      keep.textContent = 'Keep pair';
      keep.onclick = () => {
        if (!current()) return;
        keep.focus({ preventScroll: true });
        this._keepSweep({ ...evidence, recorded: new Date().toISOString(), moment: +slider.value }, token, sourceKey);
      };
      trace.append(keep);
      this._renderSweepMarks(trace, slider, evidence);
      slider.oninput = () => {
        const t = +slider.value;
        if (!current()) return;
        cursor.step = t;
        this._markSweepStep(trace, t);
        open.forEach((b, k) => { b.disabled = t >= paths[k].length; });
        const readings = paths.map(p => t < p.length ? p[t] : 'ended at ' + (p.length - 1));
        trace.querySelector('output').textContent = 'Step ' + t + ' · ' + readings.join(' → ');
      };
      slider.oninput();
    } catch {
      if (current()) trace.textContent = 'Could not verify both runs. Showing stored endings only.';
    }
  }

  // Sweep results as CSV: one column per value, one row per node.
  _exportSweepCSV() {
    const s = this._sweepLast;
    if (!s) return;
    const header = ['node', ...s.values.map(v => this._csvCell(`${s.name}=${v}`))];
    const lines = [header.join(',')];
    for (let n = 0; n < s.results[0].nodes.length; n++) {
      const label = s.results[0].nodes[n].label || s.results[0].nodes[n].type;
      lines.push([this._csvCell(label), ...s.results.map(r => r.nodes[n].mean)].join(','));
    }
    if (s.results.some(r => r.endStep)) {
      lines.push([this._csvCell('Goal reached %'), ...s.results.map(r => fmtStat(r.endedRate * 100))].join(','));
      lines.push([this._csvCell('Goal step, median of all runs'), ...s.results.map(r => (r.endBy && r.endBy.p50 != null ? r.endBy.p50 : ''))].join(','));
      if (s.results[0].goals.length > 1) {
        s.results[0].goals.forEach((g, gi) => lines.push([this._csvCell(`Ended by ${g.label} %`), ...s.results.map(r => fmtStat(r.goals[gi].rate * 100))].join(',')));
        if (s.results.some(r => r.tieRate)) lines.push([this._csvCell('Ended in a tie %'), ...s.results.map(r => fmtStat((r.tieRate || 0) * 100))].join(','));
      }
    }
    for (const m of markMetrics(s.results[0])) {
      lines.push([this._csvCell(m.label), ...s.results.map(r => m.stat(r).mean)].join(','));
    }
    for (const f of sweepFlows(s.results)) {
      lines.push([this._csvCell(`Net per step: ${resourceLabel(f, true)}`), ...f.cells.map(c => c.mean)].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: this._exportFilename('sweep.csv', this._mcKept?.base.meta.name),
    });
    a.click();
  }

  // Parameter sweep: run the batch once per value of one diagram parameter
  // (on clones — the live diagram is untouched) and tabulate per-node means
  // so the parameter's effect is visible at a glance.
  async _runSweep() {
    const name = document.getElementById('mc-sweep-param').value;
    if (!name) return;
    const runs = this._mcNum('mc-runs', 1, 1000, 100);
    const steps = this._mcNum('mc-steps', 1, 5000, 200);
    const from = this._mcNum('mc-sweep-from', -Infinity, Infinity, 0, false);
    const to = this._mcNum('mc-sweep-to', -Infinity, Infinity, 0, false);
    const count = this._mcNum('mc-sweep-count', 2, 11, 5);
    let out = document.getElementById('mc-results');
    const name2 = document.getElementById('mc-sweep-param2').value;
    if (name2 && name2 === name) {
      this._mcSay(out, 'Pick two different parameters for a grid, or set the second to (none).');
      return;
    }
    if (from === to) {
      this._mcSay(out, 'Set different "from" and "to" values: a sweep compares the parameter across a range.');
      return;
    }
    // Invalid input isn't a failed run. Leave the active result in place.
    if (name2 && this._mcNum('mc-sweep2-from', -Infinity, Infinity, 0, false) === this._mcNum('mc-sweep2-to', -Infinity, Infinity, 0, false)) {
      this._mcSay(out, 'Set different "from" and "to" values for the second parameter.');
      return;
    }
    if (this._mcBusy) return;
    this._mcBusy = true;
    out = this._mcBeginProgress('sweep');

    try {
      const values = Array.from({ length: count },
        (_, i) => Math.round((from + (to - from) * (i / (count - 1))) * 10000) / 10000);
      // One seed for every value, typed or picked here: without it each value
      // drew fresh luck and the run-by-run comparison paired nothing.
      const seed = this._mcSeed() || Math.random().toString(36).slice(2, 10);
      if (name2) { await this._runSweepGrid(out, name, values, name2, runs, steps, seed); return; }
      const source = this._mcKept, { base } = source;
      const results = [];
      for (let i = 0; i < values.length; i++) {
        const json = typeof structuredClone === 'function'
          ? structuredClone(base) : JSON.parse(JSON.stringify(base));
        json.params = { ...(json.params || {}), [name]: values[i] };
        const res = await this.engine.runMonteCarloAsync(runs, steps, {
          baseJSON: json,
          // Same sub-seed per value: differences between columns come from the
          // parameter, not from a fresh random stream.
          seed,
          shouldCancel: () => this._mcCancel,
          onProgress: (done, total) => this._mcSetProgress(out,
            `Sweeping ${name} = ${values[i]} (${i + 1}/${values.length}), run ${done}/${total}`,
            i * total + done, values.length * total),
        });
        if (!res) { this._mcCancelled(out); return; }
        results.push(res);
      }

      this._runFront();
      let html = `<p class="mc-summary">Sweep <b>${this._esc(name)}</b> ∈ [${values[0]} … ${values[values.length - 1]}]`
        + `, ${runs} runs × ${steps} steps per value`
        + (seed ? `, seed <b>${this._esc(seed)}</b>` : '') + '<br>'
        + '<span style="color:var(--text-dim)">Final mean · changed runs / total vs first setting. Select a count to inspect pairs.</span></p>';
      // Escaped: `name` is a parameter name straight out of the loaded diagram,
      // which is untrusted input (a shared #d= link, a downloaded .json/.econ,
      // a library component). Every other interpolation in this function
      // escapes; this one did not, so a parameter named with an <img onerror>
      // ran the diagram author's script in the app's own origin the moment the
      // reader pressed Run sweep.
      html += '<div class="mc-table-wrap"><table><thead><tr><th>Node</th>'
        + values.map(v => `<th>${this._esc(name)}=${v}</th>`).join('') + '</tr></thead><tbody>';
      for (let n = 0; n < results[0].nodes.length; n++) {
        html += `<tr data-node="${this._esc(results[0].nodes[n].id)}"><td>${this._esc(results[0].nodes[n].label || results[0].nodes[n].type)}</td>`
          + results.map((r, i) => i ? this._sweepCell(results[0], r, n, i, name + '=' + values[i], true)
            : `<td title="95% interval ${fmtStat(r.nodes[n].lo)} to ${fmtStat(r.nodes[n].hi)}">${fmtStat(r.nodes[n].mean)}</td>`).join('') + '</tr>';
      }
      if (results.some(r => r.endStep)) {
        html += '<tr><td>Goal reached</td>'
          + results.map(r => `<td>${fmtStat(r.endedRate * 100)}%</td>`).join('') + '</tr>';
        html += '<tr><td title="The step by which half of all runs reached the goal">Goal step (median)</td>'
          + results.map(r => `<td>${r.endBy && r.endBy.p50 != null ? r.endBy.p50 : `not by ${r.maxSteps}`}</td>`).join('') + '</tr>';
        // Several goals: which one ended the runs, per value (win vs lose).
        if (results[0].goals.length > 1) {
          results[0].goals.forEach((g, gi) => {
            html += `<tr><td title="Share of runs this goal ended">Ended by ${this._esc(g.label)}</td>`
              + results.map(r => `<td>${fmtStat(r.goals[gi].rate * 100)}%</td>`).join('') + '</tr>';
          });
          if (results.some(r => r.tieRate)) {
            html += '<tr><td title="Share of runs where several goals were met on the same step">Ended in a tie</td>'
              + results.map(r => `<td>${fmtStat((r.tieRate || 0) * 100)}%</td>`).join('') + '</tr>';
          }
        }
      }
      const marks = markMetrics(results[0]);
      for (const m of marks) {
        html += `<tr class="sweep-mark"><td title="Mean across runs">${this._esc(m.label)}</td>`
          + results.map(r => { const s = m.stat(r); return `<td title="95% interval ${fmtStat(s.lo)} to ${fmtStat(s.hi)}">${fmtStat(s.mean)}</td>`; }).join('') + '</tr>';
      }
      // Each resource's net per step (faucets minus sinks) per value: which
      // value brings it back to balanced?
      const net = sweepFlows(results);
      const netLabel = f => `Net per step: ${this._resourceHtml(f)}`;
      for (const f of net) {
        html += `<tr class="sweep-net"><td title="Faucets minus sinks, mean across runs">${netLabel(f)}</td>`
          + f.cells.map(c => `<td title="95% interval ${fmtStat(c.lo)} to ${fmtStat(c.hi)}, `
            + `${c.sign > 0 ? 'inflating' : c.sign < 0 ? 'deflating' : 'could be either'}">`
            + `${c.mean > 0 ? '+' : ''}${fmtStat(c.mean)}${c.sign ? ' *' : ''}</td>`).join('') + '</tr>';
      }
      html += '</tbody></table></div>';
      if (net.length) {
        html += '<p class="mc-summary sweep-balance"><b>Balanced</b> (net per step crosses 0, straight line between the two values either side)<br>'
          + net.map(f => `${this._resourceHtml(f)}: ${this._esc(balanceText(name, values, f.cells))}`).join('<br>') + '</p>';
        // Zoom in: rerun the sweep around a balance point's 95% range.
        const zooms = net.map(f => {
          const z = zoomRange(values, f.cells);
          if (!z) return '';
          return `<button class="btn sweep-zoom" data-param="${this._esc(name)}" data-from="${z.from}" data-to="${z.to}">`
            + `<i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i> Zoom in on ${this._resourceHtml(f)} (${fmtStat(z.from)}..${fmtStat(z.to)})</button>`;
        }).join(' ');
        if (zooms.trim()) html += `<p class="mc-actions">${zooms}</p>`;
      }
      // Run r had the same seed at every value, so each value pairs with the
      // first run by run and the luck they share cancels out.
      const hits = (res, id) => res.endNodes.map(e => ((id == null ? e != null : e === id) ? 100 : 0));
      const cell = pd => `<td title="95% interval ${fmtStat(pd.lo)} to ${fmtStat(pd.hi)}${pd.sign ? ', a clear difference' : ', could be chance'}">`
        + `${pd.mean > 0 ? '+' : ''}${fmtStat(pd.mean)}${pd.sign ? ' *' : ''}</td>`;
      const rest = results.slice(1);
      html += `<p class="mc-summary">Difference from <b>${this._esc(name)}=${values[0]}</b>, run by run`
        + '<br><span style="color:var(--text-dim)">Each run is compared with the run that had the same seed at the first value. '
        + '* marks a difference clear at 95%; with many cells, about 1 in 20 unchanged ones is marked by chance.</span></p>';
      html += '<div class="mc-table-wrap"><table><thead><tr><th>Node</th>'
        + rest.map((_, i) => `<th>${this._esc(name)}=${values[i + 1]}</th>`).join('') + '</tr></thead><tbody>';
      for (let n = 0; n < results[0].nodes.length; n++) {
        html += `<tr><td>${this._esc(results[0].nodes[n].label || results[0].nodes[n].type)}</td>`
          + rest.map((r, j) => this._sweepCell(results[0], r, n, j + 1, name + '=' + values[j + 1])).join('') + '</tr>';
      }
      if (results.some(r => r.endStep)) {
        html += '<tr><td title="Change in the share of runs that reached the goal, in percentage points">Goal reached (points)</td>'
          + rest.map(r => cell(pairedDiff(hits(results[0]), hits(r)))).join('') + '</tr>';
        if (results[0].goals.length > 1) {
          results[0].goals.forEach(g => {
            html += `<tr><td title="In percentage points">Ended by ${this._esc(g.label)} (points)</td>`
              + rest.map(r => cell(pairedDiff(hits(results[0], g.id), hits(r, g.id)))).join('') + '</tr>';
          });
        }
      }
      for (const m of marks) {
        html += `<tr class="sweep-mark-diff"><td>${this._esc(m.label)}</td>`
          + rest.map(r => cell(pairedDiff(m.of(results[0]), m.of(r)))).join('') + '</tr>';
      }
      for (const f of net) {
        html += `<tr class="sweep-net-diff"><td>${netLabel(f)}</td>`
          + f.cells.slice(1).map(c => cell(pairedDiff(f.cells[0].samples, c.samples))).join('') + '</tr>';
      }
      html += '</tbody></table></div>';
      html += '<p class="mc-actions"><button class="btn" id="mc-export-sweep">'
        + '<i class="fa-solid fa-download" aria-hidden="true"></i> Export sweep (CSV)</button></p>';
      // Export and paired replay both use the completed sweep.
      this._sweepLast = { name, values, results };
      out.innerHTML = html;
      this._bindSweepPairs(out, source, this._sweepLast);
      this._markMCStale();
      document.getElementById('mc-export-sweep')
        .addEventListener('click', () => this._exportSweepCSV());
      for (const b of out.querySelectorAll('.sweep-zoom')) b.addEventListener('click', () => {
        // Opening the window again puts the first parameter back in the menu.
        document.getElementById('mc-sweep-param').value = name;
        this._pickSweep2('');
        document.getElementById('mc-sweep-from').value = b.dataset.from;
        document.getElementById('mc-sweep-to').value = b.dataset.to;
        document.getElementById('mc-sweep-run').click();
      });
    } catch (e) {
      this._mcCancelled(out, e);
    } finally {
      this._mcBusy = false;
      this._mcSetRunning(false);
    }
  }

  // Grid over two parameters: one batch per cell, all on one seed, so the
  // four corners pair run by run and the interaction shows whether one knob
  // changes what the other does.
  async _runSweepGrid(out, name, values, name2, runs, steps, seed) {
    const from = this._mcNum('mc-sweep2-from', -Infinity, Infinity, 0, false);
    const to = this._mcNum('mc-sweep2-to', -Infinity, Infinity, 0, false);
    const count = this._mcNum('mc-sweep2-count', 2, 11, 3);
    this._mcKept.settings = this._settingsOf('sweep');   // second range now clamped
    const values2 = Array.from({ length: count },
      (_, i) => Math.round((from + (to - from) * (i / (count - 1))) * 10000) / 10000);
    const base = this.diagram.toJSON();
    const total = values.length * values2.length;
    const grid = [];
    for (let i = 0; i < values.length; i++) {
      grid.push([]);
      for (let j = 0; j < values2.length; j++) {
        const json = structuredClone(base);
        json.params = { ...(json.params || {}), [name]: values[i], [name2]: values2[j] };
        const k = i * values2.length + j;
        const res = await this.engine.runMonteCarloAsync(runs, steps, {
          baseJSON: json, seed, shouldCancel: () => this._mcCancel,
          onProgress: (done, n) => this._mcSetProgress(out,
            `Grid ${name} = ${values[i]}, ${name2} = ${values2[j]} (${k + 1}/${total}), run ${done}/${n}`,
            k * n + done, total * n),
        });
        if (!res) { this._mcCancelled(out); return; }
        grid[i].push(res);
      }
    }
    const metrics = sensitivityRows(grid[0][0], steps);
    const goalAt = metrics.findIndex(m => m.label === 'Goal reached (%)');
    this._runFront();
    this._gridLast = { name, values, name2, values2, grid, metrics, runs, steps, seed };
    this._renderSweepGrid(out, goalAt >= 0 ? goalAt : 0);
  }

  _renderSweepGrid(out, metric) {
    const { name, values, name2, values2, grid, metrics, runs, steps, seed } = this._gridLast;
    const esc = v => this._esc(v);
    const mean = xs => xs.reduce((t, x) => t + x, 0) / xs.length;
    const m = metrics[metric];
    const cells = grid.map(row => row.map(res => mean(m.of(res))));
    const flat = cells.flat();
    const lo = Math.min(...flat), span = Math.max(...flat) - lo;
    // Brighter = higher, scaled to this metric's own range.
    const shade = v => (span > 0 ? `color-mix(in srgb, var(--accent) ${Math.round(8 + 47 * (v - lo) / span)}%, transparent)` : 'transparent');
    let html = `<p class="mc-summary">Grid <b>${esc(name)}</b> × <b>${esc(name2)}</b>, ${runs} runs × ${steps} steps per cell`
      + `, seed <b>${esc(seed)}</b><br><span style="color:var(--text-dim)">Cells show the mean across runs; `
      + 'brighter is higher.</span></p>';
    html += '<p class="mc-section-row"><label>Show <select id="mc-grid-metric">'
      + metrics.map((x, k) => `<option value="${k}"${grid[0][0].nodes[k] ? ` data-node="${esc(grid[0][0].nodes[k].id)}"` : ''}${k === metric ? ' selected' : ''}>${esc(x.label)}</option>`).join('')
      + '</select></label></p>';
    html += `<div class="mc-table-wrap"><table class="grid-table"><thead><tr><th>${esc(name)} \\ ${esc(name2)}</th>`
      + values2.map(v => `<th>${v}</th>`).join('') + '</tr></thead><tbody>'
      + values.map((v, i) => `<tr><td>${v}</td>`
        + cells[i].map(x => `<td style="background:${shade(x)}">${fmtStat(x)}</td>`).join('') + '</tr>').join('')
      + '</tbody></table></div>';
    // The first parameter's effect at the second's last value minus its
    // effect at the first value, run by run.
    const [a, b] = [values.length - 1, values2.length - 1];
    const pd = interaction(m.of(grid[0][0]), m.of(grid[a][0]), m.of(grid[0][b]), m.of(grid[a][b]));
    html += `<p class="mc-summary" id="mc-grid-inter">Interaction at the corners: <b>${pd ? fmtDiff(pd) : 'n/a'}</b><br>`
      + `<span style="color:var(--text-dim)">The change from ${esc(name)}=${values[0]} to ${values[a]} when `
      + `${esc(name2)}=${values2[b]}, minus that change when ${esc(name2)}=${values2[0]}, run by run with its 95% interval. `
      + 'Zero means no mean interaction at these four corners. Interior values can differ. * marks a clear difference.</span></p>';
    html += '<p class="mc-actions"><button class="btn" id="mc-export-grid">'
      + '<i class="fa-solid fa-download" aria-hidden="true"></i> Export grid (CSV)</button></p>';
    out.innerHTML = html;
    document.getElementById('mc-grid-metric')
      .addEventListener('change', e => this._renderSweepGrid(out, Number(e.target.value)));
    document.getElementById('mc-export-grid').addEventListener('click', () => this._exportSweepGridCSV());
    this._markMCStale();
  }

  // One row per cell: both values, then every metric's mean.
  _exportSweepGridCSV() {
    const { name, values, name2, values2, grid, metrics } = this._gridLast;
    const mean = xs => xs.reduce((t, x) => t + x, 0) / xs.length;
    const lines = [[this._csvCell(name), this._csvCell(name2), ...metrics.map(m => this._csvCell(m.label))].join(',')];
    values.forEach((v, i) => values2.forEach((w, j) =>
      lines.push([v, w, ...metrics.map(m => mean(m.of(grid[i][j])))].join(','))));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: this._exportFilename('sweep-grid.csv', this._mcKept?.base.meta.name),
    }).click();
  }

  // ── Find a setting ──────────────────────────────────────────────────────────
  // Search one parameter for the value that meets a target (seekTarget), one batch
  // per value tried, all on one seed so only the parameter differs.

  // What can be a target: the same measures sweeps and sensitivity use.
  _seekMetrics(steps) {
    const job = this.engine._mcSetup(1, 1);
    return sensitivityRows({ nodes: job.tracked, goals: job.goals, marks: job.marks, endedRate: 0 }, steps);
  }

  _seedSeek(name) {
    this._seedSweepRange(name, 'mc-seek');
    const cur = Math.abs(this.diagram.params[name]);
    document.getElementById('mc-seek-step').value = Number.isInteger(cur) && cur > 0 ? 1 : cur ? Number((10 ** (Math.floor(Math.log10(cur)) - 1)).toPrecision(1)) : 0.01;
  }

  async _runSeek() {
    const name = document.getElementById('mc-seek-param').value;
    let out = document.getElementById('mc-results');
    if (!name || this._mcBusy) return;
    const runs = this._mcNum('mc-runs', 2, 1000, 100), steps = this._mcNum('mc-steps', 1, 5000, 200);
    const from = this._mcNum('mc-seek-from', -Infinity, Infinity, 0, false), to = this._mcNum('mc-seek-to', -Infinity, Infinity, 1, false);
    const target = this._mcNum('mc-seek-target', -Infinity, Infinity, 0, false), op = document.getElementById('mc-seek-op').value;
    if (from === to) { this._mcSay(out, 'Set different "from" and "to" values to search between.'); return; }
    // Finer than a thousandth of the range costs batches and changes nothing.
    const step = this._mcNum('mc-seek-step', Number((Math.abs(to - from) / 1000).toPrecision(1)), Math.abs(to - from), Math.abs(to - from) / 100, false);
    const metric = this._seekMetrics(steps)[document.getElementById('mc-seek-metric').value];
    const current = this.diagram.params[name], base = this.diagram.toJSON();
    const seed = this._mcSeed() || Math.random().toString(36).slice(2, 10);
    this._mcBusy = true;
    out = this._mcBeginProgress('seek');
    try {
      const search = seekTarget({ from, to, step, current, op, target });
      let s = search.next();
      for (let k = 1; !s.done; k++) {
        const res = await this.engine.runMonteCarloAsync(runs, steps, {
          baseJSON: { ...structuredClone(base), params: { ...base.params, [name]: s.value } }, seed,
          shouldCancel: () => this._mcCancel,
          onProgress: (done, total) => this._mcSetProgress(out, `Trying ${name} = ${s.value} (value ${k}), run ${done}/${total}`, done, total),
        });
        if (!res) { this._mcCancelled(out); return; }
        s = search.next(metric.stat(res));
      }
      this._runFront();
      this._renderSeek(out, { name, metric: metric.label, op, target, current, runs, steps, seed, ...s.value });
    } catch (e) {
      this._mcCancelled(out, e);
    } finally {
      this._mcBusy = false;
      this._mcSetRunning(false);
    }
  }

  _renderSeek(out, r) {
    const esc = v => this._esc(v), want = `${r.op === '<=' ? 'at most' : 'at least'} ${r.target}`;
    const range = s => `${fmtStat(s.lo)} to ${fmtStat(s.hi)}`;
    let say = '';
    if (!r.just) {
      const ends = r.closest.value === r.points[0].value || r.closest.value === r.points.at(-1).value;
      say = `No value tried gets there. The closest is ${r.name} = ${r.closest.value}, at ${fmtStat(r.closest.stat.mean)}.` + (ends ? ' That is the end of the range, so try a wider one.' : '');
    } else if (!r.just.edges) say = 'Every value tried gets there.';
    else if (r.met) say = `The current ${r.name} already gets there. This is how far it can move.`;
    if (r.just?.edges > 1) say += ' The target is met in more than one place. This is the one nearest the current value.';
    if (r.just && !r.clear) say += ` No value is clear of the target at ${r.runs} runs.`;
    const row = (what, value, stat, apply) => `<tr><td>${what}</td><td>${value}</td><td>${fmtStat(stat.mean)}</td><td>${range(stat)}</td>`
      + `<td>${apply ? `<button class="btn mc-seek-apply" data-param="${esc(r.name)}" data-value="${value}">Apply</button>` : ''}</td></tr>`;
    const same = r.just && r.clear && r.just.value === r.clear.value;
    out.innerHTML = `<p class="mc-summary"><b>${esc(r.metric)}</b> ${want}, by changing <b>${esc(r.name)}</b>. ${r.points.length} values, ${r.runs} runs × ${r.steps} steps each, seed <b>${esc(r.seed)}</b></p>`
      + (say ? `<p class="mc-summary" id="mc-seek-say">${esc(say.trim())}</p>` : '')
      + `<div class="mc-table-wrap"><table id="mc-seek"><thead><tr><th></th><th>${esc(r.name)}</th><th>result</th><th>95% interval</th><th></th></tr></thead><tbody>`
      + (r.just && !same ? row('Just meets it', r.just.value, r.just.stat, r.just.value !== r.current) : '')
      + (r.clear ? row('Clearly meets it', r.clear.value, r.clear.stat, r.clear.value !== r.current) : '')
      + (r.just ? '' : row('Closest', r.closest.value, r.closest.stat, r.closest.value !== r.current))
      + (r.now ? row('Current', r.current, r.now, false) : '') + '</tbody></table></div>'
      + this._seekCurve(r);
    for (const b of out.querySelectorAll('.mc-seek-apply')) b.addEventListener('click', () => {
      this.diagram.params[r.name] = Number(b.dataset.value);
      this._refreshRegistersAtRest();
      this.renderer.render(); this._renderProps(); this._commit();
      this._toast(`${r.name} is now ${b.dataset.value}`);
    });
  }

  // Every value tried, with its interval, against the target.
  _seekCurve(r) {
    const W = 520, H = 150, L = 44, R = 12, T = 10, B = 20, p = r.points;
    const lo = Math.min(r.target, ...p.map(q => q.stat.lo)), hi = Math.max(r.target, ...p.map(q => q.stat.hi)), span = hi - lo || 1;
    const x = v => L + (v - p[0].value) / (p.at(-1).value - p[0].value || 1) * (W - L - R), y = v => T + (1 - (v - lo) / span) * (H - T - B);
    const line = k => p.map((q, i) => `${i ? 'L' : 'M'}${x(q.value).toFixed(1)},${y(q.stat[k]).toFixed(1)}`).join(' ');
    const back = [...p].reverse().map(q => `L${x(q.value).toFixed(1)},${y(q.stat.lo).toFixed(1)}`).join(' ');
    const label = `${r.metric} for ${r.name} from ${p[0].value} to ${p.at(-1).value}, target ${r.target}.`;
    return `<svg class="mc-bands-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${this._esc(label)}"><title>${this._esc(label)}</title>`
      + `<line class="mc-band-axis" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/><path class="mc-band-area" d="${line('hi')} ${back} Z"/>`
      + `<line class="mc-band-mean" x1="${L}" y1="${y(r.target).toFixed(1)}" x2="${W - R}" y2="${y(r.target).toFixed(1)}"/><path class="mc-band-median" d="${line('mean')}"/>`
      + [r.just, r.clear].filter(Boolean).map(q => `<circle cx="${x(q.value).toFixed(1)}" cy="${y(q.stat.mean).toFixed(1)}" r="4" fill="var(--accent)"/>`).join('')
      + `<text class="mc-band-tick" x="${L - 6}" y="${T + 6}" text-anchor="end">${fmtStat(hi)}</text><text class="mc-band-tick" x="${L - 6}" y="${H - B}" text-anchor="end">${fmtStat(lo)}</text>`
      + `<text class="mc-band-tick" x="${W - R}" y="${(y(r.target) - 5).toFixed(1)}" text-anchor="end">target ${fmtStat(r.target)}</text>`
      + `<text class="mc-band-tick" x="${L}" y="${H - 5}">${this._esc(r.name)} ${p[0].value}</text><text class="mc-band-tick" x="${W - R}" y="${H - 5}" text-anchor="end">${p.at(-1).value}</text></svg>`;
  }

  // ── Sensitivity analysis ─────────────────────────────────────────────────────
  // Perturb every diagram parameter by ±pct% one at a time and measure how much
  // each tracked node's mean outcome responds. The metric per (parameter, node)
  // cell is the central-difference **elasticity** — the % change in the node's
  // mean final value per 1% change in the parameter:
  //
  //     E = ((H − L) / B) / (2·δ)
  //
  // where B is the baseline mean, H/L the mean with the parameter scaled up/down
  // by δ. Elasticity is dimensionless, so values are comparable across the whole
  // grid: which knobs move which outputs, and by how much. Each batch reuses the
  // existing Monte Carlo runner on a clone (the live diagram is untouched), and
  // all batches share one seed (common random numbers) so cell differences come
  // from the parameter, not RNG noise.
  async _runSensitivity() {
    const allParams = Object.entries(this.diagram.params || {});
    // Only parameters with a non-zero value can be scaled by a percentage.
    const params = allParams.filter(([, v]) => isFinite(v) && v !== 0);
    const skipped = allParams.filter(([, v]) => !(isFinite(v) && v !== 0)).map(([k]) => k);
    let out = document.getElementById('mc-results');
    if (!params.length) {
      this._mcSay(out, 'No non-zero parameters to perturb. Define a parameter with a non-zero value in the Params rail panel, then try again.');
      return;
    }
    if (this._mcBusy) return;
    this._mcBusy = true;

    const runs = this._mcNum('mc-runs', 1, 1000, 100);
    const steps = this._mcNum('mc-steps', 1, 5000, 200);
    const pct = this._mcNum('mc-sens-pct', 1, 50, 10, false);
    const delta = pct / 100;
    // Common random numbers: a shared seed across baseline/low/high isolates the
    // parameter's effect from sampling noise. Default to a fixed internal seed.
    const seed = this._mcSeed() || 'sensitivity';
    const base = this.diagram.toJSON();
    const clone = () => (typeof structuredClone === 'function'
      ? structuredClone(base) : JSON.parse(JSON.stringify(base)));
    const totalBatches = 1 + params.length * 2;
    let batch = 0;
    const prog = (label) => (done, total) => this._mcSetProgress(out,
      `Sensitivity: ${label} (batch ${batch}/${totalBatches}), run ${done}/${total}`,
      (batch - 1) * total + done, totalBatches * total);
    const cancelled = () => this._mcCancelled(out);

    try {
      batch = 1;
      out = this._mcBeginProgress('sensitivity');
      const baseRes = await this.engine.runMonteCarloAsync(runs, steps, {
        baseJSON: base, seed, shouldCancel: () => this._mcCancel, onProgress: prog('baseline'),
      });
      if (!baseRes) { cancelled(); return; }
      const mean = xs => xs.reduce((t, x) => t + x, 0) / xs.length;
      const rows = sensitivityRows(baseRes, steps);
      const baseline = rows.map(r => mean(r.of(baseRes)));

      // matrix[paramIndex][rowIndex] = {e, lo, hi, clear}, or null when undefined.
      const matrix = [], means = [];
      for (let p = 0; p < params.length; p++) {
        const [name, val] = params[p];

        const lowJSON = clone();
        lowJSON.params = { ...(lowJSON.params || {}), [name]: val * (1 - delta) };
        batch++;
        const lowRes = await this.engine.runMonteCarloAsync(runs, steps, {
          baseJSON: lowJSON, seed, shouldCancel: () => this._mcCancel, onProgress: prog(`${name} −${pct}%`),
        });
        if (!lowRes) { cancelled(); return; }

        const highJSON = clone();
        highJSON.params = { ...(highJSON.params || {}), [name]: val * (1 + delta) };
        batch++;
        const highRes = await this.engine.runMonteCarloAsync(runs, steps, {
          baseJSON: highJSON, seed, shouldCancel: () => this._mcCancel, onProgress: prog(`${name} +${pct}%`),
        });
        if (!highRes) { cancelled(); return; }

        // Same seeds in all three batches, so each run's high - low cancels
        // the luck they share and the interval shows what is noise.
        // A flat slope can hide a rise on both sides. Keep the two measured
        // means, not the entire batches or a reconstruction from the slope.
        const ends = [];
        matrix.push(rows.map(r => {
          const low = r.of(lowRes), high = r.of(highRes);
          ends.push([mean(low), mean(high)]);
          return elasticity(r.of(baseRes), low, high, delta);
        }));
        means.push(ends);
      }

      this._runFront();
      this._sensLast = {
        params: params.map(([k]) => k), rows: rows.map(r => r.label), nodes: baseRes.nodes.map(n => n.id), baseline, matrix,
        pct, runs, steps, seed, skipped, means, settings: params.map(([, v]) => v),
      };
      out.innerHTML = this._renderSensitivity(this._sensLast);
      this._bindSensitivity(out);
      document.getElementById('mc-export-sens')
        .addEventListener('click', () => this._exportSensitivityCSV());
    } catch (e) {
      this._mcCancelled(out, e);
    } finally {
      this._mcBusy = false;
      this._mcSetRunning(false);
    }
  }

  // Diverging cell colour for an elasticity: green when the node moves with the
  // parameter, red when it moves against; brighter = stronger. Magnitude is
  // clamped at `cap` so a few large values don't wash out the rest of the grid.
  _sensColor(e) {
    if (e == null || !isFinite(e) || e === 0) return 'transparent';
    const cap = 1.5;
    const a = Math.max(0.08, Math.min(1, Math.abs(e) / cap) * 0.82);
    const rgb = e > 0 ? '76,175,80' : '239,83,80';
    return `rgba(${rgb},${a.toFixed(3)})`;
  }

  _bindSensitivity(out) {
    const table = out.querySelector('.sens-table');
    let selected;
    table.addEventListener('click', event => {
      const button = event.target.closest('.sens-read');
      if (!button) return;
      table.querySelector('.sens-detail')?.remove();
      selected?.setAttribute('aria-pressed', 'false');
      if (selected === button) { selected = null; return; }
      selected = button;
      button.setAttribute('aria-pressed', 'true');
      const row = document.createElement('tr');
      row.className = 'sens-detail';
      const cell = row.insertCell();
      cell.colSpan = table.tHead.rows[0].cells.length;
      const reading = document.createElement('div');
      reading.className = 'sens-reading';
      reading.setAttribute('role', 'status');
      cell.append(reading);
      button.closest('tr').after(row);
      reading.textContent = button.parentElement.title;
      reading.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  _renderSensitivity(s) {
    const { params, rows, nodes = [], baseline, matrix, pct, runs, steps, seed, skipped, means, settings } = s;
    const esc = v => this._esc(v);
    const fmt = e => (Math.abs(e) < 0.005 ? fmtStat(e) : String(Math.round(e * 100) / 100));
    // The largest mean clear |elasticity| is the most influential knob.
    const paramScore = sensitivityScores(matrix);
    let topName = null, topScore = -1;
    paramScore.forEach((score, p) => { if (score > topScore) { topScore = score; topName = params[p]; } });

    let html = `<p class="mc-summary">Sensitivity: each parameter perturbed <b>±${pct}%</b>`
      + `, ${runs} runs × ${steps} steps per batch, seed <b>${esc(seed)}</b><br>`
      + '<span style="color:var(--text-dim)"><b>Elasticity</b>: % change in a node per 1% change in the parameter. '
      + 'Select a cell for measured means. Faded intervals include zero or lack a second run.</span></p>';

    if (topName != null && topScore > 0) {
      html += `<p class="sens-top">Largest score in this test: <b>${esc(topName)}</b> `
        + `(mean |elasticity| ${fmt(topScore)}, unclear effects count as zero).</p>`;
    } else {
      html += '<p class="mc-stale-badge">No clear nonzero elasticity in this test. '
        + 'Equal endpoints can still differ from the baseline.</p>';
    }

    html += '<div class="sens-legend"><span>opposite</span>'
      + '<span class="sens-grad" role="img" aria-label="red to green elasticity scale"></span>'
      + '<span>same direction</span>'
      + '<span style="margin-left:auto">“n/a” = baseline ≈ 0 (undefined)</span></div>';

    // Rows by their strongest response, so the rows a knob moves come first.
    // Fold only when every measured mean equals its baseline. Keep n/a
    // inspectable: a zero baseline says nothing about the perturbed outputs.
    const peak = i => Math.max(...matrix.map(col => (col[i] == null || !isFinite(col[i].e) ? -1 : Math.abs(col[i].e))));
    const order = rows.map((_, i) => i).sort((a, b) => peak(b) - peak(a));
    const moved = order.filter(i => peak(i) !== 0 || means.some(col => col[i].some(v => v !== baseline[i])));
    const unmoved = order.filter(i => !moved.includes(i));

    html += '<div class="mc-table-wrap"><table class="sens-table"><thead><tr><th>Node</th>'
      + params.map((name, p) => `<th title="mean |elasticity| ${fmt(paramScore[p])}, unclear effects count as zero">${esc(name)}</th>`).join('')
      + '</tr></thead><tbody>';
    for (const i of moved) {
      const label = esc(rows[i]);
      html += `<tr data-measure="${i}"${nodes[i] ? ` data-node="${esc(nodes[i])}"` : ''}><td title="baseline mean ${fmtStat(baseline[i])}">${label}</td>`;
      for (let p = 0; p < params.length; p++) {
        const c = matrix[p][i], [low, high] = means[p][i], base = baseline[i];
        const defined = c != null && isFinite(c.e);
        const effect = !defined ? 'undefined' : low !== high ? 'changed' : low === base ? 'flat' : 'symmetric';
        const value = settings[p], delta = pct / 100;
        const show = x => Number(x.toPrecision(12));
        const side = x => x === base ? 'same' : (x > base ? '+' : '') + fmtStat(x - base);
        const detail = `${esc(params[p])} → ${label} · −${pct}% / baseline / +${pct}%: ${show(value * (1 - delta))} / ${value} / ${show(value * (1 + delta))}`
          + ` · Means: ${show(low)} (${side(low)}) / ${show(base)} / ${show(high)} (${side(high)}) · `
          + (defined ? `Elasticity ${fmt(c.e)}, 95% interval ${fmt(c.lo)} to ${fmt(c.hi)}${c.clear ? '' : ', not clear'}`
            : 'Elasticity undefined: baseline ≈ 0');
        const text = defined ? fmt(c.e) + (effect === 'symmetric' ? (low > base ? ' · both higher' : ' · both lower') : '') : 'n/a';
        const cls = !defined ? 'sens-na' : c.clear ? 'sens-cell' : 'sens-cell sens-noise';
        html += `<td class="${cls}" style="background:${c?.clear ? this._sensColor(c.e) : 'transparent'}" title="${detail}">`
          + `<button class="sens-read" data-effect="${effect}" aria-pressed="false" aria-label="${detail}">${text}</button></td>`;
      }
      html += '</tr>';
    }
    html += '</tbody></table></div>';
    if (unmoved.length) {
      html += `<p class="sens-unaffected">Not moved: mean unchanged at all tested settings (${unmoved.length}): `
        + `${unmoved.map(i => esc(rows[i])).join(', ')}.</p>`;
    }

    if (skipped && skipped.length) {
      html += `<p class="mc-stale-badge">Skipped (value 0, can’t scale by a percent): `
        + `${skipped.map(esc).join(', ')}.</p>`;
    }
    html += '<p class="mc-actions"><button class="btn" id="mc-export-sens">'
      + '<i class="fa-solid fa-download" aria-hidden="true"></i> Export sensitivity (CSV)</button></p>';
    return html;
  }

  // One row per node (and goal row): baseline mean, then per parameter the
  // elasticity and its 95% interval.
  _exportSensitivityCSV() {
    const s = this._sensLast;
    if (!s) return;
    const header = ['node', 'baseline_mean', ...s.params.flatMap(p =>
      ['elasticity', 'elasticity_lo', 'elasticity_hi'].map(k => this._csvCell(`${k}:${p}`)))];
    const lines = [header.join(',')];
    const r4 = v => Math.round(v * 10000) / 10000;
    for (let i = 0; i < s.rows.length; i++) {
      const row = [this._csvCell(s.rows[i]), s.baseline[i]];
      for (let p = 0; p < s.params.length; p++) {
        const c = s.matrix[p][i];
        row.push(...(c == null || !isFinite(c.e) ? ['', '', ''] : [r4(c.e), r4(c.lo), r4(c.hi)]));
      }
      lines.push(row.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: this._exportFilename('sensitivity.csv', this._mcKept?.base.meta.name),
    });
    a.click();
  }

  // ── Design tests (assertions) ───────────────────────────────────────────────
  // The Checks rail panel: edit the assertions saved with the diagram and check
  // them against a fresh isolated run, or across a Monte Carlo batch, without
  // touching the live canvas state. CLI twin: `node cli.js <file> --check`.

  _designTestsPanel(panel) {
    const list = this.diagram.assertions;
    list.forEach((src, i) => {
      const row = document.createElement('div');
      row.className = 'prop-row inline-row';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = src;
      inp.placeholder = 'always gold < 500';
      inp.style.cssText = 'flex:1;font-family:var(--mono);font-size:11px;min-width:0;';
      const validate = () => {
        let ok = true;
        try { parseAssertion(inp.value); } catch { ok = false; }
        const flag = !ok && inp.value.trim();
        inp.style.borderColor = flag ? 'var(--red)' : '';
        inp.title = flag ? 'Does not parse. Use a quantifier (always, never, eventually, at end, at step N) plus a formula.' : '';
      };
      validate();
      // Update live while typing; the panel's delegated change listener
      // commits one undo step on blur (same pattern as the Params editor).
      inp.addEventListener('input', () => { list[i] = inp.value; validate(); });
      const del = document.createElement('button');
      del.className = 'btn';
      del.style.cssText = 'padding:2px 8px;flex-shrink:0';
      del.setAttribute('aria-label', 'Delete check');
      del.appendChild(this._faIcon('xmark'));
      del.addEventListener('click', () => {
        list.splice(i, 1);
        this._renderPropsFocused(() => this._panelAddButton());
        this._commit();
      });
      row.appendChild(inp); row.appendChild(del);
      panel.appendChild(row);
    });

    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'props-empty';
      p.textContent = 'No checks yet. Try: always gold < 500';
      panel.appendChild(p);
    }

    const addBtn = document.createElement('button');
    addBtn.textContent = '+ Add check';
    addBtn.className = 'btn var-add-btn';
    addBtn.addEventListener('click', () => {
      list.push('');
      // The new check is the last row, and it is empty and waiting for input.
      this._renderPropsFocused(() => {
        const rows = document.querySelectorAll('#props-content .prop-row input[type="text"]');
        return rows[rows.length - 1];
      });
      this._commit();
    });
    panel.appendChild(addBtn);

    this._section(panel, 'Check against a run');
    // Free typing; Check clamps the value and writes it back (_mcNum).
    const numField = (label, id, value) => {
      const inp = this._field(panel, label, 'number', value, () => {});
      inp.id = id; inp.previousElementSibling.htmlFor = id;   // keep the label tied
    };
    numField('Steps', 'check-steps', this._checkSteps ?? 200);
    numField('Monte Carlo runs', 'check-runs', this._checkRuns ?? 100);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:6px;margin-top:6px;';
    const onceBtn = document.createElement('button');
    onceBtn.className = 'btn';
    onceBtn.id = 'check-run-once';
    onceBtn.style.flex = '1';
    onceBtn.append(this._faIcon('play'), ' Check once');
    const mcBtn = document.createElement('button');
    mcBtn.className = 'btn';
    mcBtn.id = 'check-run-mc';
    mcBtn.style.flex = '1';
    mcBtn.append(this._faIcon('dice'), ' Check batch');
    btnRow.appendChild(onceBtn); btnRow.appendChild(mcBtn);
    panel.appendChild(btnRow);

    const results = document.createElement('div');
    results.id = 'design-check-results';
    results.style.marginTop = '8px';
    panel.appendChild(results);
    onceBtn.disabled = mcBtn.disabled = !!this._checking;
    if (this._checking) results.textContent = 'Checking…'; else this._showChecks();

    // The panel may be drawn again or closed while this plays, so everything is looked up by id.
    const check = async (id, msg, play) => {
      const $ = id => document.getElementById(id), say = text => { const box = $('design-check-results'); if (box) box.textContent = text; };
      const free = on => { this._checking = !on; for (const b of ['check-run-once', 'check-run-mc']) if ($(b)) $(b).disabled = !on; };
      const key = this._checkKey(); free(false); say(msg); this._checkFailed = null;
      try { this._checkResults = { ...await play(say), key }; } catch (e) { this._checkFailed = { text: this._failedText(e, this._checkResults), key: this._checkKey() }; }
      free(true);
      if (!$('design-check-results')) return;
      if (document.activeElement === document.body && !this._modalOpen()) $(id).focus();   // a disabled button loses it
      this._showChecks();
      if (this._checkFailed) this._announce(this._checkFailed.text);
    };
    onceBtn.addEventListener('click', () => {
      this.engine.stop(); this._syncRunButton();
      this._checkSteps = this._mcNum('check-steps', 1, 5000, 200);
      check('check-run-once', 'Checking, one run…', () => this._runDesignChecks(this._checkSteps));
    });
    mcBtn.addEventListener('click', () => {
      this.engine.stop(); this._syncRunButton();
      this._checkSteps = this._mcNum('check-steps', 1, 5000, 200);
      const runs = this._checkRuns = this._mcNum('check-runs', 1, 5000, 100);
      check('check-run-mc', `Checking, ${runs} runs…`, say => this._runDesignChecksMC(runs, this._checkSteps,
        (done, total) => say(`Checking run ${done} / ${total}…`)));
    });
  }

  // What a check result belongs to: the model, its seed and its list of checks.
  _checkKey() {
    const json = this.diagram.toJSON();
    return modelKey(json) + JSON.stringify([json.seed, json.assertions || []]);
  }

  // The last check result, with what there is to know about it above: that the last try broke
  // off, and that it is about another state of the model.
  _showChecks() {
    const box = document.getElementById('design-check-results'), key = this._checkKey(), note = (className, textContent) => box.prepend(Object.assign(document.createElement('p'), { className, textContent }));
    box.textContent = '';
    if (this._checkResults) this._renderCheckResults(box, this._checkResults);
    if (this._checkResults && this._checkResults.key !== key) note('mc-stale-badge', 'The model or its checks have changed since this result.');
    if (this._checkFailed?.key === key) note('mc-empty', this._checkFailed.text);
  }

  // Parse the saved assertion list into checkable + broken entries.
  _parseDesignChecks() {
    const valid = [], invalid = [];
    for (const s of this.diagram.assertions || []) {
      const t = String(s || '').trim();
      if (!t) continue;
      try { valid.push(parseAssertion(t)); }
      catch { invalid.push({ src: t, pass: false, detail: 'does not parse', invalid: true }); }
    }
    return { valid, invalid };
  }

  // Check the saved assertions against one fresh isolated run (the diagram's
  // own seed applies, like the CLI). Resolves to a result object for
  // _renderCheckResults; also used directly by the smoke test.
  async _runDesignChecks(steps = 200) {
    const { valid, invalid } = this._parseDesignChecks();
    const base = this.diagram.toJSON();
    const dg = Diagram.analysisCopy(base);
    const eng = new SimEngine(dg);
    const checker = new AssertionChecker(valid);
    eng.reset();
    checker.check(eng);
    for (let i = 0; i < steps && !eng.ended; i++) { eng.doStep(); checker.check(eng); }
    return { mode: 'single', steps: eng.step, ended: !!eng.ended, results: [...checker.finish(eng), ...invalid] };
  }

  // Check the saved assertions inside every trial of a Monte Carlo batch
  // (seeded from the diagram's run seed when one is set).
  async _runDesignChecksMC(runs = 100, steps = 200, onProgress = null) {
    const { valid, invalid } = this._parseDesignChecks();
    const checkers = new Map();
    const perRun = [];
    await this.engine.runMonteCarloAsync(runs, steps, {
      seed: this.diagram.seed || null,
      perStep: (eng, r) => {
        if (!checkers.has(r)) checkers.set(r, new AssertionChecker(valid));
        checkers.get(r).check(eng);
      },
      onTrialEnd: (eng, r) => { perRun[r] = checkers.get(r).finish(eng); checkers.delete(r); },
      onProgress,
    });
    let cleanRuns = 0;
    const agg = valid.map(a => ({ src: a.src, fails: 0, first: null }));
    for (let r = 0; r < perRun.length; r++) {
      let clean = true;
      (perRun[r] || []).forEach((res, i) => {
        if (res.pass === null) return;
        if (!res.pass) {
          clean = false;
          agg[i].fails++;
          if (!agg[i].first) agg[i].first = `run ${r + 1}: ${res.detail}`;
        }
      });
      if (clean) cleanRuns++;
    }
    const averages = summarizeAverages(valid, perRun);
    return { mode: 'mc', runs, steps, cleanRuns, results: agg.filter((_, i) => valid[i].quant !== 'average'), averages, invalid };
  }

  // ── Feedback loops panel ────────────────────────────────────────────────────
  // The Loops rail panel: detect every feedback cycle in the causal graph
  // (js/loops.js), classify it, and spotlight it on the canvas on click.

  _loopsPanel(panel) {
    const { loops, truncated } = detectLoops(this.diagram);
    if (!loops.length) {
      const p = document.createElement('p');
      p.className = 'props-empty';
      // A truncated search that found nothing has not shown there is nothing:
      // saying so flatly told users of one long ring that their diagram had no
      // loops at all.
      p.textContent = truncated
        ? 'None found, but the diagram is large and the search stopped early. A longer loop could exist.'
        : 'No feedback loops';
      panel.appendChild(p);
      return;
    }

    const badgeColors = { R: '#bf360c', B: '#1565c0', F: '#455a64', '?': '#616161' };
    const badgeNames = { R: 'reinforcing (amplifies)', B: 'balancing (stabilizes)', F: 'resource circulation', '?': 'unclear link direction' };
    const signGlyph = s => (s > 0 ? '+' : (s < 0 ? '-' : '?'));

    // How many of each kind, which also says what the letters mean.
    this._readout(panel, [['R', 'amplifies'], ['B', 'stabilizes'], ['F', 'circulates'], ['?', 'unclear']]
      .map(([t, does]) => [`${t} ${does}`, loops.filter(l => l.type === t).length]).filter(([, n]) => n).map(([l, n]) => [l, () => String(n)]));
    if (truncated) this._info(panel, 'Large diagram. Some longer loops are left out.');

    loops.forEach((loop, i) => {
      const row = document.createElement('div');
      row.className = 'loop-row';
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      const active = this._activeLoopIdx === i;
      row.style.cssText = 'display:flex;align-items:baseline;gap:6px;padding:4px 6px;margin:2px 0;'
        + 'border-radius:6px;cursor:pointer;border:1px solid '
        + (active ? 'var(--accent)' : 'var(--border)') + ';';

      const badge = document.createElement('span');
      badge.textContent = loop.type;
      badge.title = badgeNames[loop.type];
      badge.style.cssText = 'display:inline-block;min-width:16px;text-align:center;padding:1px 5px;'
        + `border-radius:9px;font-size:10px;font-weight:700;color:#fff;flex-shrink:0;background:${badgeColors[loop.type]};`;

      const body = document.createElement('div');
      body.style.cssText = 'min-width:0;';
      const chain = document.createElement('div');
      chain.style.cssText = 'font-size:11px;word-break:break-word;';
      chain.textContent = [...loop.labels, loop.labels[0]].join(' → ');
      const detail = document.createElement('div');
      detail.style.cssText = 'font-size:10px;color:var(--text-dim);font-family:var(--mono);';
      detail.textContent = loop.links.map(l => `${signGlyph(l.sign)} ${l.kinds.join('/')}`).join(', ');
      body.appendChild(chain); body.appendChild(detail);

      row.appendChild(badge); row.appendChild(body);
      const toggle = () => this._spotlightLoop(active ? null : i, loop);
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      panel.appendChild(row);
    });
  }

  // Spotlight loop `i` on the canvas (null clears). Rerenders the panel so
  // the active row is outlined.
  _spotlightLoop(i, loop) {
    this._activeLoopIdx = i == null ? null : i;
    this.renderer.emphasis = i == null ? null : {
      nodes: new Set(loop.nodes),
      conns: new Set(loop.connIds),
    };
    this.renderer.render();
    this._renderProps();
  }

  // ── Spike attribution (why-popover) ─────────────────────────────────────────
  // Clicking a point on the timeline asks "why did this change here": a small
  // popover breaks the step's delta into inflows, outflows and modifiers
  // (js/attribution.js) and spotlights the contributing connections.

  _showWhyPopover(nodeId, index, clientX, clientY) {
    this._closeWhyPopover();
    const data = attributeChange(this.diagram, this.engine.history, nodeId, index);
    if (!data) return;

    const fmt = v => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));
    const signed = v => (v > 0 ? '+' : '') + fmt(v);

    const pop = document.createElement('div');
    pop.id = 'why-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Change breakdown for ${data.label}`);
    pop.style.cssText = 'position:fixed;z-index:1000;max-width:300px;min-width:230px;'
      + 'background:var(--panel);border:1px solid var(--accent);border-radius:10px;'
      + 'padding:10px 12px;font-size:11px;color:var(--text);box-shadow:0 8px 24px rgba(0,0,0,.45);';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:baseline;gap:6px;margin-bottom:2px;';
    const name = document.createElement('b');
    name.textContent = data.label;
    const span = document.createElement('span');
    span.style.cssText = 'color:var(--text-dim);font-size:10px;';
    span.textContent = data.initial ? 'run start'
      : (data.fromStep + 1 === data.toStep ? `step ${data.toStep}` : `steps ${data.fromStep} → ${data.toStep}`);
    head.appendChild(name); head.appendChild(span);
    pop.appendChild(head);

    const deltaLine = document.createElement('div');
    deltaLine.style.cssText = 'font-family:var(--mono);font-size:11px;margin-bottom:6px;';
    deltaLine.textContent = data.initial
      ? `starts at ${fmt(data.to)}`
      : `${fmt(data.from)} → ${fmt(data.to)}  (Δ ${signed(data.delta)})`;
    pop.appendChild(deltaLine);

    const row = (amount, label, dim) => {
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;gap:8px;align-items:baseline;margin:2px 0;';
      const a = document.createElement('span');
      a.style.cssText = 'font-family:var(--mono);min-width:44px;text-align:right;flex-shrink:0;'
        + `color:${amount > 0 ? 'var(--green)' : (amount < 0 ? 'var(--red)' : 'var(--text-dim)')};`;
      a.textContent = signed(amount);
      const t = document.createElement('span');
      t.style.cssText = 'word-break:break-word;' + (dim ? 'color:var(--text-dim);' : '');
      t.textContent = label;
      r.appendChild(a); r.appendChild(t);
      pop.appendChild(r);
    };

    if (data.initial) {
      const p = document.createElement('div');
      p.style.cssText = 'color:var(--text-dim);';
      p.textContent = 'This is the run start. Click a later point to see what changed it.';
      pop.appendChild(p);
    } else if (data.register) {
      const p = document.createElement('div');
      p.style.cssText = 'color:var(--text-dim);';
      p.textContent = 'Changed by its formula, not by a flow.';
      pop.appendChild(p);
    } else if (!data.entries.length && data.delta === 0) {
      const p = document.createElement('div');
      p.style.cssText = 'color:var(--text-dim);';
      p.textContent = 'No change across this span.';
      pop.appendChild(p);
    } else {
      for (const e of data.entries) row(e.amount, `${e.label} (${e.kind})`);
      if (data.residual !== 0) row(data.residual, 'internal changes (conversions, queue losses, clamps)', true);
    }

    const hint = document.createElement('div');
    hint.style.cssText = 'margin-top:6px;font-size:10px;color:var(--text-dim);';
    hint.textContent = 'Esc or click away to close';
    pop.appendChild(hint);

    document.body.appendChild(pop);
    const rect = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(clientX + 12, window.innerWidth - rect.width - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(clientY + 12, window.innerHeight - rect.height - 8)) + 'px';

    // Spotlight the node and its contributing connections while open.
    this._whyPrevEmphasis = this.renderer.emphasis;
    const nodes = new Set([nodeId]);
    const conns = new Set();
    for (const e of data.entries) {
      if (!e.connId) continue;
      conns.add(e.connId);
      const c = this.diagram.connections.get(e.connId);
      if (c) { nodes.add(c.sourceId); nodes.add(c.targetId); }
    }
    this.renderer.emphasis = { nodes, conns };
    this.renderer.render();

    const onKey = (e) => { if (e.key === 'Escape') this._closeWhyPopover(); };
    const onDown = (e) => { if (!pop.contains(e.target)) this._closeWhyPopover(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    this._whyPopover = pop;
    this._whyCleanup = () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }

  _closeWhyPopover() {
    if (!this._whyPopover) return;
    this._whyCleanup?.();
    this._whyPopover.remove();
    this._whyPopover = null;
    this._whyCleanup = null;
    this.renderer.emphasis = this._whyPrevEmphasis || null;
    this._whyPrevEmphasis = null;
    this.renderer.render();
  }

  _renderCheckResults(container, data) {
    container.innerHTML = '';
    // Darker fills than the raw tokens so white text keeps WCAG AA contrast
    // (matches .btn-primary / the running Run button convention).
    const chip = (pass, text) => {
      const c = document.createElement('span');
      c.textContent = text;
      c.style.cssText = 'display:inline-block;padding:1px 7px;border-radius:9px;font-size:10px;'
        + `font-weight:700;color:#fff;flex-shrink:0;background:${pass ? '#2e7d32' : '#c62828'};`;
      return c;
    };
    const row = (pass, label, sub) => {
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;align-items:baseline;gap:6px;margin:3px 0;';
      // pass === null: an average check, which one run cannot judge.
      const c = chip(pass, pass === null ? 'SKIP' : (pass ? 'PASS' : 'FAIL'));
      if (pass === null) c.style.background = '#546e7a';
      r.appendChild(c);
      const t = document.createElement('span');
      t.style.cssText = 'font-family:var(--mono);font-size:11px;word-break:break-word;';
      t.textContent = label;
      r.appendChild(t);
      container.appendChild(r);
      if (sub) {
        const s = document.createElement('div');
        s.style.cssText = 'margin:0 0 4px 46px;font-size:10px;color:var(--text-dim);';
        s.textContent = sub;
        container.appendChild(s);
      }
    };
    const head = document.createElement('div');
    head.style.cssText = 'font-size:11px;color:var(--text-dim);margin-bottom:4px;';
    if (data.mode === 'single') {
      head.textContent = `One run, ${data.steps} steps${data.ended ? ' (goal ended the run)' : ''}:`;
      container.appendChild(head);
      if (!data.results.length) { head.textContent = 'No checks to run yet.'; return; }
      for (const r of data.results) row(r.pass, r.src, r.pass ? '' : r.detail);
    } else {
      head.textContent = `${data.cleanRuns} of ${data.runs} runs passed every check (${data.steps} steps each):`;
      container.appendChild(head);
      if (!data.results.length && !(data.averages || []).length && !data.invalid.length) { head.textContent = 'No checks to run yet.'; return; }
      for (const a of data.results) {
        row(a.fails === 0, a.src, a.fails === 0 ? '' : `failed in ${a.fails}/${data.runs} runs (first: ${a.first})`);
      }
      for (const a of data.averages || []) row(a.pass, a.src, a.detail);
      for (const r of data.invalid) row(false, r.src, r.detail);
    }
  }
}

App._mixin(AppAnalysis);
