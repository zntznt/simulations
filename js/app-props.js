// Properties panel and the diagram-rail feature editors.
//
// These methods were split out of app.js to keep the App class manageable.
// They are mixed onto App.prototype below, so every call site is unchanged
// (this._x(), window.app._x()). Load order in index.html: after app.js, which
// defines class App; the DOMContentLoaded handler that does `new App()` runs
// only after every sync <script> has executed, so the prototype is complete
// by construction time.

class AppProps {
  // ── Selection ─────────────────────────────────────────────────────────────

  _onSelect(id, type, count = 1) {
    if (!this._foldVisitLive(this._foldVisit, id, type)) this._foldVisit = null;
    const was = this._selectedId;
    this._selectedId = id;
    this._selectedType = type;
    this._selCount = count;
    // Selecting something hands the panel back to the selection view (clicking
    // empty canvas keeps whatever diagram feature is open).
    if (id && this._activeFeature) { this._activeFeature = null; this._syncRailButtons(); }
    this._renderProps();
    // A new stop in a fold visit starts at its title, with Back clear of Close on a phone.
    // A rebuild of the same stop keeps its scroll, and Back restores the one from before.
    if (this._foldVisit && id !== was) document.getElementById('props-content').scrollTop = 0;
    // Inspecting a folded endpoint is navigation, not a turn or a new listener.
    if (this._navigatingFold) { this._positionTour(); return; }
    // With the knob open, picking a wire or node turns that one instead.
    // Not by a right click: its menu can be opened to watch that node, and has a way to turn it.
    // In the workspace a node is listened to: a press on it comes by onPick, this is Tab on the canvas.
    // Tab passes wires too, and Enter there turns one.
    if (this._fieldOn() && type === 'node') { if (id !== was && count <= 1 && !this.editor._byMenu && !this._byKnob) this._listenTo(id); }
    else if (this._fieldOn() && this.editor._byKeys) { /* only looked at */ }
    else if (this._knob && id && count <= 1 && id !== this._knob.id && !this.editor._byMenu) this._openKnob(id, true);
    // A tour step can spotlight a field inside this panel. Rebuilding it can
    // remove that element (deselecting during the Rate step, say), and nothing
    // else re-ran the placement, so the cut-out stayed put over whatever now
    // occupies those pixels. Cheap no-op when no tour is running.
    this._positionTour();
  }

  // ── Properties panel ──────────────────────────────────────────────────────

  // The panel is rebuilt from scratch, which destroyed whatever control had
  // focus and dropped the keyboard to <body> (Checkpoint now, Fork from, any
  // button that re-renders its own panel). Remember the focused control by a
  // stable key (its id, a data-* attribute or its aria-label) and its position,
  // then focus the rebuilt equivalent.
  _renderProps() {
    const panel = document.getElementById('props-content');
    const focusables = () => [...panel.querySelectorAll('input, select, textarea, button, [tabindex="0"]')]
      .filter(e => !e.disabled && e.getClientRects().length);
    const a = document.activeElement;
    let key = null, pos = -1;
    // Text fields commit on change, which fires as focus is already leaving
    // them (a click on the canvas, a Tab): pulling it back would hijack that.
    const typing = a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT'
      && !['checkbox', 'radio', 'color', 'range', 'button'].includes(a.type)));
    if (a && a !== panel && !typing && panel.contains(a)) {
      pos = focusables().indexOf(a);
      const data = [...a.attributes].find(at => at.name.startsWith('data-'));
      if (a.id && !a.id.startsWith('fld-')) key = `#${CSS.escape(a.id)}`;
      else if (data) key = `${a.tagName}[${data.name}="${CSS.escape(data.value)}"]`;
      else if (a.getAttribute('aria-label')) key = `${a.tagName}[aria-label="${CSS.escape(a.getAttribute('aria-label'))}"]`;
    }
    const hadTrial = !!document.getElementById('try-canvas');
    this._buildProps(panel);
    if (hadTrial) {
      this._trialPoint = null;
      this._trialOnNodes = false;
      this._showDock();
    }
    if (pos === -1 && !key) return;
    if (panel.contains(document.activeElement)) return;   // a caller already placed it
    const list = focusables();
    const back = (key && list.find(e => e.matches(key))) || list[Math.min(pos, list.length - 1)];
    if (back) back.focus();
  }

  // Phone widths: the closed bottom sheet is translated off-screen, so take it
  // out of the Tab order and the accessibility tree too.
  _syncPropsInert() {
    const open = document.body.classList.contains('props-open');
    document.getElementById('props-panel').inert = !open && matchMedia('(max-width: 768px)').matches;
  }

  _buildProps(panel) {
    this._foldPanels = [];
    panel.innerHTML = '';
    this._clearSparklines();

    // Touch layout: the props panel is a bottom sheet that only slides up when
    // there is something to show (a selection or an active rail feature).
    document.body.classList.toggle('props-open',
      !!(this._activeFeature || (!this._knob && !this.renderer.finding && (this._selectedId || this._selCount > 1))));
    this._syncPropsInert();

    // A diagram-rail feature takes over the panel when active, replacing the
    // selection view until it's toggled off (or a node/connection is selected).
    const meta = this._activeFeature && this._featureMeta()[this._activeFeature];
    panel.parentElement.setAttribute('aria-label', meta ? meta.title : 'Properties');
    if (this._activeFeature) {
      if (meta) {
        this._title(panel, meta.title, meta.kb);
        meta.render(panel);
        return;
      }
    }

    if (this._selCount > 1) {
      panel.innerHTML = `<p class="props-empty"><b>${this._selCount} nodes selected.</b><br>`
        + 'Drag to move them together. Ctrl+C / Ctrl+V to copy, Ctrl+D to duplicate, Del to delete.</p>';
      return;
    }

    if (!this._selectedId) {
      this._diagramProps(panel);
      return;
    }

    if (this._selectedType === 'node') {
      const node = this.diagram.nodes.get(this._selectedId);
      if (node) { this._nodeProps(panel, node); this._knobButton(panel, node.id); }
    } else if (this._selectedType === 'conn') {
      const conn = this.diagram.connections.get(this._selectedId);
      if (conn) { this._connProps(panel, conn); this._heldReadout(panel, conn); this._knobButton(panel, conn.id); }
    } else if (this._selectedType === 'group') {
      const group = this.diagram.groups.get(this._selectedId);
      if (group) this._groupProps(panel, group);
    } else if (this._selectedType === 'note') {
      const note = this.diagram.notes.get(this._selectedId);
      if (note) this._noteProps(panel, note);
    } else if (this._selectedType === 'chart') {
      const chart = this.diagram.charts.get(this._selectedId);
      if (chart) this._chartProps(panel, chart);
    }
  }

  // ── Simulation meta (default panel + presentation) ─────────────────────────

  // Apply the simulation's presentation meta to the live UI: canvas
  // background, accent color scheme, display font (lazy-loaded from Google
  // Fonts), and the document title.
  _applyMeta() {
    const meta = this.diagram.meta || (this.diagram.meta = Diagram.defaultMeta());
    this.renderer.setBackground(meta.bgColor);
    const doc = document.getElementById('doc-name');
    if (doc) { doc.textContent = meta.name || 'Untitled'; doc.classList.toggle('untitled', !meta.name); }

    const rootStyle = document.documentElement.style;
    const scheme = COLOR_SCHEMES[meta.scheme];
    if (scheme && meta.scheme !== 'default') {
      rootStyle.setProperty('--accent', scheme.accent);
      rootStyle.setProperty('--accent2', scheme.accent2);
    } else {
      rootStyle.removeProperty('--accent');
      rootStyle.removeProperty('--accent2');
    }

    // Display font: inject (or retarget) a single Google Fonts stylesheet
    // link, then point the --font stack at the family. '' restores the
    // built-in stack. If the fetch fails (offline), the fallbacks apply.
    let link = document.getElementById('gfont-link');
    // Only a family from the curated list. meta.font arrives with the diagram,
    // which is untrusted input, and it was pasted straight into a third-party
    // stylesheet URL: opening a shared link fired a request to
    // fonts.googleapis.com carrying a string of the diagram author's choosing,
    // telling them the reader's IP and that they had opened it. It also went
    // raw into the --font CSS value. Anything not on the list falls back to the
    // built-in stack, which is what an unset font already does.
    const font = GOOGLE_FONTS.includes(meta.font) ? meta.font : '';
    if (font) {
      const href = 'https://fonts.googleapis.com/css2?family='
        + encodeURIComponent(font).replace(/%20/g, '+')
        + ':wght@400;600;700&display=swap';
      if (!link) {
        link = document.createElement('link');
        link.id = 'gfont-link';
        link.rel = 'stylesheet';
        document.head.appendChild(link);
      }
      if (link.getAttribute('href') !== href) link.setAttribute('href', href);
      rootStyle.setProperty('--font', `'${font}', 'Space Grotesk', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`);
    } else {
      if (link) link.remove();
      rootStyle.removeProperty('--font');
    }

    document.title = meta.name ? `${meta.name} (Simulations)` : 'Simulations Economy Designer';
    const embedTitle = document.getElementById('embed-title');
    if (embedTitle) embedTitle.textContent = meta.name ? `${meta.name} · ` : '';
  }

  // Rasterize the live SVG canvas into a small data-URL thumbnail. Async:
  // calls cb('') if the browser can't rasterize (e.g. tainted canvas).
  _captureThumbnail(cb) {
    try {
      const svg = this.renderer.svg;
      const w = svg.clientWidth || 800, h = svg.clientHeight || 600;
      const clone = svg.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('width', w);
      clone.setAttribute('height', h);
      const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const tw = 320, th = Math.max(1, Math.round(tw * h / w));
        const c = document.createElement('canvas');
        c.width = tw; c.height = th;
        c.getContext('2d').drawImage(img, 0, 0, tw, th);
        URL.revokeObjectURL(url);
        let dataUrl = '';
        try { dataUrl = c.toDataURL('image/jpeg', 0.78); } catch {}
        cb(dataUrl);
      };
      img.onerror = () => { URL.revokeObjectURL(url); cb(''); };
      img.src = url;
    } catch { cb(''); }
  }

  // Default panel (nothing selected): simulation-wide settings — name and
  // description, captured thumbnail, appearance (color scheme / canvas
  // background / display font), and file metadata. Per-element properties
  // take the panel over on selection; mechanics live in the right-hand rail.
  _diagramProps(panel) {
    const meta = this.diagram.meta;
    this._title(panel, 'Simulation');

    // The heading above a control. Returns its id for aria-labelledby: these
    // controls had no accessible name at all.
    const field = (labelText) => {
      const l = document.createElement('div');
      l.className = 'field-label';
      l.textContent = labelText;
      l.id = this._uid();
      panel.appendChild(l);
      return l.id;
    };

    // ── Identity ────────────────────────────────────────────────────────────
    const nameLbl = field('Name');
    const name = document.createElement('input');
    name.setAttribute('aria-labelledby', nameLbl);
    name.type = 'text'; name.className = 'wide-input';
    name.value = meta.name; name.placeholder = 'Untitled simulation';
    name.addEventListener('change', () => {
      meta.name = name.value.trim();
      this._applyMeta(); this._commit();
    });
    panel.appendChild(name);

    const descLbl = field('Description');
    const desc = document.createElement('textarea');
    desc.setAttribute('aria-labelledby', descLbl);
    desc.className = 'wide-input sim-desc';
    desc.rows = 3; desc.value = meta.description;
    desc.placeholder = 'What does this simulation model?';
    desc.addEventListener('change', () => { meta.description = desc.value.trim(); this._commit(); });
    panel.appendChild(desc);

    // ── Run ───────────────────────────────────────────────────────────────────
    // A run seed pins the RNG so a live run is reproducible — the GUI counterpart
    // to the CLI's --seed and the Monte Carlo modal's batch seed. Set-once and
    // saved with the diagram, so it belongs here rather than on the mechanics rail.
    this._sep(panel);
    const seedLbl = document.createElement('div');
    seedLbl.className = 'field-label field-label-row';
    // In its own span so the input's name is "Run seed", not that plus the
    // help button's label.
    const seedText = document.createElement('span');
    seedText.textContent = 'Run seed';
    seedText.id = this._uid();
    seedLbl.appendChild(seedText);
    this._helpButton(seedLbl, 'seed', 'Learn about the run seed in the guide');
    panel.appendChild(seedLbl);

    const seedInp = document.createElement('input');
    seedInp.type = 'text';
    seedInp.setAttribute('aria-labelledby', seedText.id);
    seedInp.className = 'wide-input';
    seedInp.value = this.diagram.seed || '';
    seedInp.placeholder = 'random each run';
    seedInp.title = 'Any text or number. The same seed reproduces the exact same run.';
    seedInp.addEventListener('change', () => {
      const v = seedInp.value.trim();
      if (v === (this.diagram.seed || '')) return;
      this.diagram.seed = v;
      this._commit();
      this._renderProps();
      // Re-arm the RNG immediately when we're at the start, so the next Run is
      // reproducible without a manual Reset. Mid-run we leave the live stream
      // alone; the new seed then takes effect on the next Reset.
      if (this.engine.step === 0 && !this.engine.running) {
        this.engine.reset();
        this.renderer.render();
        if (this._timelineVisible) this.timeline.update();
      }
    });
    panel.appendChild(seedInp);

    if (this.diagram.seed) this._readout(panel, [['Every run', () => 'the same']]);

    // ── Appearance ──────────────────────────────────────────────────────────
    this._sep(panel);
    const schemeLbl = field('Color scheme');
    const schemeSel = document.createElement('select');
    schemeSel.setAttribute('aria-labelledby', schemeLbl);
    schemeSel.className = 'wide-input';
    for (const [key, s] of Object.entries(COLOR_SCHEMES)) {
      const o = document.createElement('option');
      o.value = key; o.textContent = s.label;
      if ((meta.scheme || 'default') === key) o.selected = true;
      schemeSel.appendChild(o);
    }
    schemeSel.addEventListener('change', () => {
      meta.scheme = schemeSel.value;
      this._applyMeta(); this._commit();
    });
    panel.appendChild(schemeSel);

    field('Canvas background');
    const bgRow = document.createElement('div');
    bgRow.className = 'sim-bg-row';
    const bg = document.createElement('input');
    bg.type = 'color'; bg.value = meta.bgColor || '#0d0e11';
    bg.setAttribute('aria-label', 'Canvas background color');
    bg.addEventListener('input', () => {
      meta.bgColor = bg.value;
      this.renderer.setBackground(meta.bgColor);
    });
    bg.addEventListener('change', () => this._commit());
    const bgReset = document.createElement('button');
    bgReset.className = 'btn'; bgReset.textContent = 'Reset';
    bgReset.addEventListener('click', () => {
      meta.bgColor = '';
      bg.value = '#0d0e11';
      this.renderer.setBackground('');
      this._commit();
    });
    bgRow.appendChild(bg); bgRow.appendChild(bgReset);
    panel.appendChild(bgRow);

    const fontLbl = field('Display font');
    const fontSel = document.createElement('select');
    fontSel.setAttribute('aria-labelledby', fontLbl);
    fontSel.className = 'wide-input';
    const defOpt = document.createElement('option');
    defOpt.value = ''; defOpt.textContent = 'Space Grotesk (default)';
    fontSel.appendChild(defOpt);
    for (const f of GOOGLE_FONTS) {
      const o = document.createElement('option');
      o.value = f; o.textContent = f;
      if (meta.font === f) o.selected = true;
      fontSel.appendChild(o);
    }
    fontSel.addEventListener('change', () => {
      meta.font = fontSel.value;
      this._applyMeta(); this._commit();
    });
    panel.appendChild(fontSel);

    // ── File and thumbnail, folded: rarely needed while designing ──
    this._sep(panel);
    const outer = panel;
    {
    const panel = document.createElement('details');
    panel.className = 'props-fold';
    const sum = document.createElement('summary');
    sum.textContent = 'File details';
    panel.appendChild(sum);
    outer.appendChild(panel);
    const field = (text) => { const l = document.createElement('div'); l.className = 'field-label'; l.textContent = text; panel.appendChild(l); };
    field('Thumbnail');
    const thumbBox = document.createElement('div');
    thumbBox.className = 'sim-thumb';
    if (meta.thumbnail) {
      const img = document.createElement('img');
      img.src = meta.thumbnail; img.alt = 'Diagram thumbnail';
      thumbBox.appendChild(img);
    } else {
      thumbBox.classList.add('empty');
      thumbBox.textContent = 'No thumbnail yet';
    }
    panel.appendChild(thumbBox);
    const thumbRow = document.createElement('div');
    thumbRow.className = 'sim-thumb-actions';
    const capBtn = document.createElement('button');
    capBtn.className = 'btn';
    capBtn.appendChild(this._faIcon('camera'));
    capBtn.appendChild(document.createTextNode(' Capture from canvas'));
    capBtn.addEventListener('click', () => {
      capBtn.disabled = true;
      this._captureThumbnail(url => {
        capBtn.disabled = false;
        if (!url) { alert('Could not capture the canvas in this browser.'); return; }
        meta.thumbnail = url;
        this._commit(); this._renderProps();
      });
    });
    thumbRow.appendChild(capBtn);
    if (meta.thumbnail) {
      const clr = document.createElement('button');
      clr.className = 'btn'; clr.textContent = 'Remove';
      clr.addEventListener('click', () => { meta.thumbnail = ''; this._commit(); this._renderProps(); });
      thumbRow.appendChild(clr);
    }
    panel.appendChild(thumbRow);

    field('File');
    const metaList = document.createElement('div');
    metaList.className = 'sim-meta';
    const fmtDate = ts => ts ? new Date(ts).toLocaleString() : 'n/a';
    const sizeKB = (JSON.stringify(this.diagram.toJSON()).length / 1024).toFixed(1);
    const rows = [
      ['Created', fmtDate(meta.created)],
      ['Modified', fmtDate(meta.modified)],
      ['Nodes', String(this.diagram.nodes.size)],
      ['Connections', String(this.diagram.connections.size)],
      ['Size', `${sizeKB} KB`],
    ];
    for (const [k, v] of rows) {
      const r = document.createElement('div');
      r.className = 'sim-meta-row';
      r.innerHTML = `<span>${k}</span><b></b>`;
      r.querySelector('b').textContent = v;
      metaList.appendChild(r);
    }
    panel.appendChild(metaList);

    }

  }

  // ── Diagram rail + settings panel ────────────────────────────────────────
  // Metadata for each rail feature: a title and the editor that renders it into
  // a container. Editors are reused as-is; the rail supplies the title.
  _featureMeta() {
    return {
      time:      { title: 'Time mode',        kb: 'time-modes',        render: c => this._timeModeEditor(c) },
      params:    { title: 'Parameters',       kb: 'params',            render: c => this._paramsEditor(c) },
      vars:      { title: 'Custom variables', kb: 'custom-vars',       render: c => this._customVarsEditor(c) },
      resources: { title: 'Resource types',   kb: 'resource-types',    render: c => this._resourceTypesEditor(c) },
      player:    { title: 'Artificial player', kb: 'artificial-player', render: c => this._diagramAI(c) },
      branches:  { title: 'Scenario branches', kb: 'scenarios',         render: c => this._branchesPanel(c) },
      checks:    { title: 'Design tests',     kb: 'econ-assert',       render: c => this._designTestsPanel(c) },
      loops:     { title: 'Feedback loops',   kb: 'loops',             render: c => this._loopsPanel(c) },
      sinks:     { title: 'Faucets and sinks', kb: 'faucets-sinks',    render: c => this._faucetsPanel(c) },
      monitor:   { title: 'Live variables',   kb: 'live-vars',         render: c => this._liveVarsReadout(c) },
    };
  }

  _initDiagramRail() {
    const rail = document.getElementById('diagram-rail');
    if (rail) {
      rail.querySelectorAll('.rail-btn').forEach(btn => {
        btn.addEventListener('click', () => this._toggleFeature(btn.dataset.feature));
      });
    }
    // Seed toggle-state semantics for assistive tech.
    this._syncRailButtons();
    this._syncToolButtons(this.editor.tool);
  }

  // Toggle a diagram feature into the properties panel (clicking the active
  // one again returns to the selection / hint view).
  _toggleFeature(name) {
    if (name === 'fieldwork') {
      if (document.body.classList.contains('embed')) return;
      if (!this.diagram.nodes.size) {
        this._openLibrary();
        this._setLibraryTab('templates');
        return;
      }
      // Without the dock, or already in compact Fieldwork. A feature panel over it is closed first.
      if (!this._docked || this._pocket) {
        const covered = !!this._activeFeature;
        if (covered) this._closeFeature();
        if (!this._pocket) this._openPocket(); else if (!covered) this._leavePocket();
        return;
      }
      if (this._activeFeature) this._closeFeature();
      else if (this._wide && !this._runShown && this._tab === 'mixer') return this._setWide(false);
      this._startTry();
      if (this._wide) {
        this._dockTab('mixer');
        this._showSource(true);
        document.getElementById('knob-range').focus({preventScroll:true});
      }
      return;
    }
    this._activeFeature = (this._activeFeature === name) ? null : name;
    // Leaving the Loops panel drops its canvas spotlight.
    if (this._activeFeature !== 'loops' && this.renderer.emphasis) {
      this.renderer.emphasis = null;
      this._activeLoopIdx = null;
      this.renderer.render();
    }
    this._syncRailButtons();
    this._renderProps();
  }

  _closeFeature() {
    this._activeFeature = null;
    this._syncRailButtons();
    this._renderProps();
  }

  _syncRailButtons() {
    document.querySelectorAll('#diagram-rail .rail-btn').forEach(b => {
      if (b.id === 'field-entry') return this._fieldEntryState();
      const on = b.dataset.feature === this._activeFeature;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  // Time mode (synchronous turn-based vs asynchronous per-node rhythm),
  // presented as two selectable mode cards (14a).
  _timeModeEditor(panel) {
    const tm = this.diagram.timeMode || 'sync';
    for (const [key, title, desc] of [
      ['sync', 'Synchronous', 'Turn-based: every automatic node fires once per step.'],
      ['async', 'Asynchronous', 'Each automatic node fires on its own "Fire every" rhythm, set per node.'],
    ]) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'mode-card' + (tm === key ? ' active' : '');
      card.setAttribute('role', 'radio');
      card.setAttribute('aria-checked', String(tm === key));
      const h = document.createElement('div');
      h.className = 'mode-card-title';
      h.textContent = title;
      const p = document.createElement('div');
      p.className = 'mode-card-desc';
      p.textContent = desc;
      card.append(h, p);
      card.addEventListener('click', () => {
        if (this.diagram.timeMode === key) return;
        this.diagram.timeMode = key; this._renderProps(); this._commit();
      });
      panel.appendChild(card);
    }
  }

  // ── Scenario branching panel ──────────────────────────────────────────────

  _branchesPanel(panel) {
    const cpBtn = document.createElement('button');
    cpBtn.className = 'btn branch-action-btn';
    cpBtn.dataset.focusKey = 'checkpoint';
    // No step in the label: the panel is not redrawn per tick, so it went stale
    // mid-run. The toast names the step that was taken.
    cpBtn.append(this._faIcon('flag'), ' Checkpoint now');
    cpBtn.addEventListener('click', () => this._addCheckpoint());
    panel.appendChild(cpBtn);

    // Checkpoints: fork restores the full sim state (the current run is kept
    // as a ghost branch first, so nothing is lost).
    const cpSec = document.createElement('div');
    cpSec.className = 'props-sec'; cpSec.textContent = 'Checkpoints';
    panel.appendChild(cpSec);
    if (!this._checkpoints.length) {
      const p = document.createElement('p');
      p.className = 'props-info';
      p.textContent = 'None yet';
      panel.appendChild(p);
    }
    for (const cp of this._checkpoints) {
      const row = document.createElement('div');
      row.className = 'branch-row';

      const name = document.createElement('input');
      name.type = 'text'; name.value = cp.name; name.className = 'branch-name';
      name.setAttribute('aria-label', 'Checkpoint name');
      name.addEventListener('blur', () => { cp.name = name.value.trim() || cp.name; name.value = cp.name; });

      const step = document.createElement('span');
      step.className = 'branch-step'; step.textContent = `step ${cp.step}`;

      const fork = document.createElement('button');
      fork.className = 'btn branch-mini-btn';
      fork.title = 'Fork: return the simulation to this checkpoint (current run is kept as a branch)';
      fork.setAttribute('aria-label', `Fork from ${cp.name}`);
      fork.appendChild(this._faIcon('code-branch'));
      fork.addEventListener('click', () => this._forkFrom(cp));

      const del = document.createElement('button');
      del.className = 'btn branch-mini-btn';
      del.title = 'Delete checkpoint';
      del.setAttribute('aria-label', `Delete checkpoint ${cp.name}`);
      del.appendChild(this._faIcon('xmark'));
      del.addEventListener('click', () => {
        this._checkpoints = this._checkpoints.filter(c => c !== cp);
        this._renderProps();
      });

      row.append(name, step, fork, del);
      panel.appendChild(row);
    }

    // Branches: saved timelines overlaid on the timeline chart.
    const brSec = document.createElement('div');
    brSec.className = 'props-sec'; brSec.textContent = 'Branches';
    panel.appendChild(brSec);

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn branch-action-btn';
    saveBtn.append(this._faIcon('camera'), ' Save current run as branch');
    saveBtn.addEventListener('click', () => {
      const br = this._saveBranch();
      if (br) { this._toast(`Saved "${br.name}"`); this._renderProps(); }
    });
    panel.appendChild(saveBtn);

    if (!this._branches.length) {
      const p = document.createElement('p');
      p.className = 'props-info';
      p.textContent = 'None yet';
      panel.appendChild(p);
    } else if (!this.diagram.seed) {
      const br = this._branches.findLast(b => b.seed);
      if (br) {
        this._readout(panel, [['Luck on Reset', () => `same as ${br.name}`]]);
        const reroll = document.createElement('button');
        reroll.className = 'btn branch-action-btn';
        reroll.dataset.focusKey = 'reroll';
        reroll.title = 'Reset once with fresh luck. The next Reset replays the branch again.';
        reroll.append(this._faIcon('dice'), ' Reset with new luck');
        reroll.addEventListener('click', () => {
          this._freshLuckOnce = true;
          document.getElementById('btn-reset').click();
        });
        panel.appendChild(reroll);
      }
    }
    for (const br of this._branches) {
      const row = document.createElement('div');
      row.className = 'branch-row';

      const name = document.createElement('input');
      name.type = 'text'; name.value = br.name; name.className = 'branch-name';
      name.setAttribute('aria-label', 'Branch name');
      name.addEventListener('blur', () => {
        br.name = name.value.trim() || br.name; name.value = br.name;
        if (this._timelineVisible) this.timeline.update();
      });

      const steps = document.createElement('span');
      steps.className = 'branch-step';
      steps.textContent = `→ step ${br.history[br.history.length - 1].step}`;

      const eye = document.createElement('button');
      eye.className = 'btn branch-mini-btn';
      eye.title = br.visible ? 'Hide in timeline' : 'Show in timeline';
      eye.setAttribute('aria-label', `${br.visible ? 'Hide' : 'Show'} branch ${br.name}`);
      eye.setAttribute('aria-pressed', String(br.visible));
      eye.appendChild(this._faIcon(br.visible ? 'eye' : 'eye-slash'));
      eye.addEventListener('click', () => {
        br.visible = !br.visible;
        if (this._timelineVisible) this.timeline.update();
        this._renderProps();
      });

      const del = document.createElement('button');
      del.className = 'btn branch-mini-btn';
      del.title = 'Delete branch';
      del.setAttribute('aria-label', `Delete branch ${br.name}`);
      del.appendChild(this._faIcon('xmark'));
      del.addEventListener('click', () => {
        this._branches = this._branches.filter(b => b !== br);
        if (this._timelineVisible) this.timeline.update();
        this._renderProps();
      });

      row.append(name, steps, eye, del);
      panel.appendChild(row);
    }
    if (this._branches.length) {
      const box = document.createElement('div');
      box.id = 'branch-diff';
      box.className = 'props-info';
      panel.appendChild(box);
      this._renderBranchDiff();
    }
    if (this._checkpoints.length || this._branches.length) this._info(panel, 'Not saved with the diagram.');
    const latest = this._branches.at(-1);
    if (latest?.diagram) {
      // Drawn again while a comparison plays: the same button and text, which it will fill in.
      let { btn, out } = this._comparing || {};
      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'btn branch-action-btn';
        btn.dataset.focusKey = 'branch-batch';
        btn.title = `Rerun "${latest.name}" and the current model over many runs on shared seeds, with 95% intervals`;
        btn.append(this._faIcon('dice'), ' Check with a batch');
        btn.addEventListener('click', () => this._checkBranchBatch(btn));
        out = document.createElement('div');
        out.id = 'branch-batch';
        out.className = 'props-info';
      }
      panel.append(btn, out);
    }
  }

  // The latest branch's saved model vs the current one: the same runs on the
  // same seeds (run r gets seed#r in both), so the luck cancels and each
  // node's difference gets a 95% interval. Final values at the branch's
  // last step.
  async _checkBranchBatch(btn) {
    const br = this._branches.at(-1);
    const out = document.getElementById('branch-batch');
    if (!br?.diagram || !out || this._comparing) return;
    // The same model twice can only give zeros, which would read as proof that a change made in
    // the run did nothing.
    const now = this.diagram.toJSON();
    if (modelKey(br.diagram) === modelKey(now)) {
      out.textContent = 'Same model on both sides, so there is nothing to compare. A batch leaves out what was done in a run.';
      return;
    }
    const runs = 200, steps = br.history[br.history.length - 1].step;
    const seed = this.diagram.seed || br.seed || Math.random().toString(36).slice(2, 10);
    btn.disabled = true;
    this._comparing = { btn, out };
    const before = out.querySelector('.branch-diff-val') ? [...out.childNodes].filter(n => n.id !== 'branch-failed') : null;
    out.textContent = `Running ${runs} runs of each...`;
    try {
      const opts = { seed };
      const a = await this.engine.runMonteCarloAsync(runs, steps, { ...opts, baseJSON: br.diagram });
      const b = await this.engine.runMonteCarloAsync(runs, steps, { ...opts, baseJSON: now });
      if (!a || !b) { out.textContent = 'Cancelled.'; return; }
      const theirs = new Map(a.nodes.map(n => [n.id, n]));
      const rows = [];
      for (const n of b.nodes) {
        const pd = theirs.has(n.id) && pairedDiff(theirs.get(n.id).samples, n.samples);
        if (pd) rows.push([n.label || n.type, pd]);
      }
      rows.sort((x, y) => (Math.abs(y[1].sign) - Math.abs(x[1].sign)) || (Math.abs(y[1].mean) - Math.abs(x[1].mean)));
      // Goal rows from the shared sensitivityRows (the same rows as the sweep
      // and CLI), taken from whichever side has a goal. Its node rows match
      // by position, so only the goal rows past them are used here.
      const g = (a.goals.length || a.endedRate > 0) ? a : b;
      for (const row of sensitivityRows(g, steps).slice(g.nodes.length).reverse()) {
        const pd = pairedDiff(row.of(a), row.of(b));
        if (pd) rows.unshift([row.label, pd]);
      }
      out.replaceChildren(`Current vs "${br.name}", ${runs} runs × ${steps} steps, seed ${seed}. `
        + (this.engine.moves.length || br.moves ? 'Leaves out what was done in a run. ' : '') + 'Mean difference, 95% interval, * = clear:');
      for (const [label, pd] of rows.slice(0, 10)) {
        const line = document.createElement('div');
        const val = document.createElement('span');
        val.className = 'branch-diff-val';
        val.textContent = fmtDiff(pd);
        line.append(label + ' ', val);
        out.appendChild(line);
      }
      out.modelKey = modelKey(now);
      if (!rows.length) out.append('No nodes in common to compare.');
      else if (rows.length > 10) out.append(`and ${rows.length - 10} more`);
    } catch (e) {
      const p = Object.assign(document.createElement('p'), { id: 'branch-failed', className: 'mc-empty', textContent: this._failedText(e, before) });
      out.replaceChildren(p, ...(before || []));
      if (out.isConnected) this._announce(p.textContent);
    } finally {
      this._comparing = null;
      // "Current" is the model as it was at the start: say so if it no longer is.
      out.querySelector('.mc-stale-badge')?.remove();
      if (out.querySelector('.branch-diff-val') && out.modelKey !== modelKey(this.diagram.toJSON())) {
        out.prepend(Object.assign(document.createElement('p'), { className: 'mc-stale-badge', textContent: 'The model has changed since this result.' }));
      }
      btn.disabled = false;
      if (document.activeElement === document.body && !this._modalOpen()) btn.focus();   // a disabled button loses it
    }
  }

  // Live run minus the latest branch, per node, at the latest step both runs
  // recorded (histories are stride-sampled, so not every step exists in both).
  // ponytail: one run each side, so no interval; the batch sweep gives those.
  _renderBranchDiff() {
    const box = document.getElementById('branch-diff');
    const br = this._branches.at(-1);
    if (!box || !br) return;
    const live = this.engine.history;
    const replay = this._scrubIndex != null;
    let step = null, a = null, b = null;
    if (replay) {
      // A nearby sample can reverse the sign of the comparison.
      const entry = live[this._scrubIndex];
      if (!entry) { box.textContent = 'Replay reading unavailable.'; return; }
      step = entry.step;
      a = entry.snap;
      b = br.history.find(h => h.step === step)?.snap;
      if (!b) { box.textContent = `Replay · No reading for "${br.name}" at step ${step}.`; return; }
    } else {
      const theirs = new Map(br.history.map(h => [h.step, h.snap]));
      for (let i = live.length - 1; i >= 0 && !b; i--) {
        b = theirs.get(live[i].step); a = live[i].snap; step = live[i].step;
      }
      if (!b || !step) { box.textContent = `Run to compare with "${br.name}".`; return; }
    }
    // These snapshots compare node readings, not the decisions that led to them.
    const rows = [];
    let shared = 0;
    for (const [id, v] of Object.entries(a)) {
      const node = this.diagram.nodes.get(id);
      if (!node || !Number.isFinite(v) || !Number.isFinite(b[id])) continue;
      shared++;
      if (v !== b[id]) rows.push([node.label || node.type, v - b[id]]);
    }
    rows.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
    const title = `${replay ? 'Replay' : 'Live'} vs "${br.name}" at step ${step}: `;
    if (!rows.length) {
      box.textContent = title + (!shared ? 'no shared node readings.'
        : shared === 1 ? '1 shared node value matches.' : `${shared} shared node values match.`);
      return;
    }
    box.replaceChildren(title);
    for (const [label, d] of rows.slice(0, 8)) {
      const line = document.createElement('div');
      const val = document.createElement('span');
      val.className = 'branch-diff-val';
      val.textContent = (d > 0 ? '+' : '') + +d.toFixed(4);
      line.append(label + ' ', val);
      box.appendChild(line);
    }
    if (rows.length > 8) box.append(`and ${rows.length - 8} more`);
  }

  // Seed for an unseeded Reset. While a branch exists, replay the latest
  // branch's luck so a change is compared against the same rolls, not new
  // ones, unless "Reset with new luck" asked for one fresh roll. Otherwise pick fresh luck (recorded, so a later branch can reuse it).
  _branchLuck() {
    const br = !this._freshLuckOnce && this._branches.findLast(b => b.seed);
    this._freshLuckOnce = false;
    return br ? br.seed : Math.random().toString(36).slice(2, 10);
  }

  _addCheckpoint() {
    const cp = {
      id: 'cp' + (++this._cpSeq),
      name: `Checkpoint ${this._cpSeq}`,
      step: this.engine.step,
      state: this.engine.captureState(),
    };
    this._checkpoints.push(cp);
    this._toast(`Checkpointed step ${cp.step}`);
    this._renderProps();
  }

  _saveBranch(name) {
    if (this.engine.history.length < 2) {
      this._toast('Run the simulation first. Nothing to save yet.');
      return null;
    }
    const br = {
      id: 'br' + (++this._branchSeq),
      name: name || `Branch ${this._branchSeq}`,
      history: structuredClone(this.engine.history),
      seed: this.engine.runSeed,
      moves: this.engine.moves.length,
      // The model as it was, so "Check with a batch" can rerun this version.
      diagram: this.diagram.toJSON(),
      visible: true,
    };
    this._branches.push(br);
    if (this._timelineVisible) this.timeline.update();
    return br;
  }

  // Fork: keep the current run as a ghost branch, then put the simulation
  // back exactly as it was at the checkpoint. Tweak anything and press Run —
  // the new timeline plots over the ghosts.
  _forkFrom(cp) {
    this.engine.stop();
    // Leave replay first. Scrub mode makes the renderer paint a past step's
    // values over the live model, so forking while scrubbing left the canvas
    // showing the replayed step's numbers under the checkpoint's step label:
    // two different moments in one view, with the slider still pointing at a
    // history the fork has just thrown away.
    this._exitScrub();
    this._syncRunButton();
    let kept = null;
    if (this.engine.history.length >= 2
        && this.engine.history[this.engine.history.length - 1].step > cp.step) {
      kept = this._saveBranch();
    }
    this.engine.restoreState({ ...cp.state, json: this._withFolds(cp.state.json, true) });
    this._showRestored(kept);
    this._toast(kept
      ? `Forked from "${cp.name}". Previous run kept as "${kept.name}".`
      : `Back at "${cp.name}" (step ${cp.step})`);
  }

  // Another run took the place of the one on screen; `kept` is the branch it is compared with.
  // Redo passes no commit: it brings back a run of the model that is there.
  _showRestored(kept, commit = true) {
    this._clearReceipt();
    this.renderer.clearStep();
    document.getElementById('step-counter').textContent = `Step ${this.engine.step}`;
    document.getElementById('sim-status').textContent = this.engine.ended ? this._endText(this.engine.ended) : '';
    this.renderer.balls.clear();
    this._clearSparklines();
    this.renderer.render();
    this._refreshScrubber();
    if (commit) this._commit();
    // The timeline is where the comparison lives — make sure it's on screen.
    if (kept && !this._timelineVisible) document.getElementById('btn-timeline').click();
    if (this._timelineVisible) this.timeline.update();
    this._renderProps();
  }

  // Named constants available to all formulas.
  // Every name that already resolves in the shared variable store, which the
  // engine builds from parameters, custom variables, named state connections
  // and register labels (SimEngine._updateVariables). Renaming has to consult
  // all four, not just the editor being typed in: two rows agreeing on a name
  // collapse to one value at simulation time whichever editor they came from.
  // `except` is the name being edited, so a no-op rename is not a collision.
  _nameTaken(name, except) {
    const d = this.diagram;
    if (name === except) return false;
    for (const k of Object.keys(d.params || {})) if (k !== except && k === name) return true;
    for (const rv of d.customVars || []) {
      if (rv.name === except) continue;
      if (rv.name === name || ((rv.kind === 'series' || rv.kind === 'table') &&
          tableFields(rv).some(([key]) => key === name))) return true;
    }
    for (const n of d.nodes.values()) {
      if (n.type === NodeType.REGISTER && n.label !== except && n.label === name) return true;
    }
    for (const c of d.connections.values()) {
      if (c.type !== ConnectionType.STATE) continue;
      const vn = c.variableName || c.label;
      if (vn && vn !== except && vn === name) return true;
    }
    return false;
  }

  // The edit changes the authored number, not the rate snapshot for the next tick.
  // Read both stores rather than starting a countdown: reset or a manual firing
  // can publish the new value without advancing the clock.
  _showRateTiming(el) {
    const key = el.dataset.rateParam, step = this.engine.step;
    const current = this.diagram.variables[key], edited = this.diagram.params[key];
    const pending = step > 0 && Number.isFinite(current) && Number.isFinite(edited) && current !== edited;
    const text = pending ? `Live rates · step ${step + 1} reads ${current} · ${edited} pending` : '';
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !pending;
  }

  _paramOutcomes() {
    const values = Object.values(this.diagram.params);
    if (!values.length || !values.every(Number.isFinite)) return [];
    return [...this.diagram.nodes.values()].filter(n => n.type !== NodeType.SOURCE || n.limited);
  }

  // A register can be watched even when the diagram has no native knobs.
  _trySelectedParams() {
    const open = document.getElementById('try-outcome');
    if (open) { open.focus(); return true; }
    if (this._selectedType !== 'node' || this._selCount !== 1) return false;
    const outcomes = this._paramOutcomes();
    if (!outcomes.some(n => n.id === this._selectedId)) return false;
    if (this._activeFeature !== 'params') this._toggleFeature('params');
    this._previewParams(document.getElementById('props-content'), outcomes, true);
    return true;
  }

  _paramsEditor(panel) {
    const params = this.diagram.params;
    const outcomes = this._paramOutcomes();
    if (outcomes.length) {
      const preview = document.createElement('button');
      preview.id = 'try-settings';
      preview.className = 'btn';
      preview.textContent = 'Try settings';
      preview.onclick = () => this._previewParams(panel, outcomes);
      panel.appendChild(preview);
    }
    for (const [key] of Object.entries(params)) {
      const row = document.createElement('div');
      row.className = 'prop-row inline-row';
      const ki = document.createElement('input');
      ki.type = 'text'; ki.value = key; ki.placeholder = 'name';
      ki.style.flex = '1';
      ki.addEventListener('blur', e => {
        const nk = ki.value.trim();
        if (!nk || nk === key) { ki.value = key; return; }
        if (!VALID_IDENT.test(nk)) { ki.value = key; return; }
        // Without this the assignment below overwrote the other parameter and
        // deleted this one, so two rows silently became one: `gold` took this
        // row's value, the original gold was gone, and every formula reading
        // gold changed meaning with only undo to recover. The two checks above
        // already reject a bad name by reverting the field, so a colliding name
        // reverts the same way rather than destroying data.
        if (this._nameTaken(nk, key)) {
          ki.value = key;
          this._toast(`"${nk}" is already used by another parameter or variable.`);
          return;
        }
        // Rename in place: delete-and-add moved the row to the bottom.
        const entries = Object.entries(params);
        for (const [k] of entries) delete params[k];
        for (const [k, v] of entries) params[k === key ? nk : k] = v;
        // The rebuild destroys whatever Tab was moving to; the panel keeps its
        // shape, so land on the control at the same position.
        const controls = () => [...document.querySelectorAll('#props-content input, #props-content button')];
        const at = controls().indexOf(e.relatedTarget);
        this._renderPropsFocused(() => (at >= 0 ? controls()[at] : null));
        this._commit();
      });
      const vi = document.createElement('input');
      vi.type = 'number'; vi.value = params[key]; vi.style.flex = '1';
      // The row is name + value + delete with no visible label, so without this
      // a screen reader announces the value as an anonymous blank spin button.
      vi.setAttribute('aria-label', `Value of ${key}`);
      const timing = document.createElement('div');
      timing.className = 'props-info';
      timing.dataset.rateParam = key;
      timing.id = `rate-timing-${key}`;
      timing.setAttribute('role', 'status');
      vi.setAttribute('aria-describedby', timing.id);
      this._showRateTiming(timing);
      ki.setAttribute('aria-label', `Name of parameter ${key}`);
      // Update live as you type, but commit one undo step on blur (the panel's
      // delegated `change` listener) rather than per keystroke.
      vi.addEventListener('input', () => {
        const n = parseFloat(vi.value);
        if (isFinite(n)) params[key] = n;
        this._showRateTiming(timing);
        if (this._refreshRegistersAtRest()) this.renderer.render();
      });
      const delBtn = document.createElement('button');
      delBtn.appendChild(this._faIcon('xmark'));
      delBtn.setAttribute('aria-label', 'Delete parameter');
      delBtn.className = 'btn';
      delBtn.style.cssText = 'padding:2px 8px;flex-shrink:0';
      delBtn.addEventListener('click', () => {
        delete params[key];
        this._renderPropsFocused(() => this._panelAddButton());
        this._commit();
      });
      row.appendChild(ki); row.appendChild(vi); row.appendChild(delBtn);
      panel.append(row, timing);
    }

    const addBtn = document.createElement('button');
    addBtn.textContent = '+ Add parameter';
    addBtn.className = 'btn var-add-btn';
    addBtn.addEventListener('click', () => {
      let k = 'param' + (Object.keys(params).length + 1);
      while (params[k] !== undefined) k += '_';
      params[k] = 0;
      // Land on the name box of the row that was just created, which is what
      // the user is about to type into.
      this._renderPropsFocused(() =>
        document.querySelector(`#props-content input[aria-label="Name of parameter ${k}"]`));
      this._commit();
    });
    panel.appendChild(addBtn);
  }


  // A match here says nothing about other nodes, or about earlier steps.
  _otherOutcomes(box, outcomes, watched, original, preview) {
    const a = original.values, b = preview.values;
    if (original.step !== preview.step || !Number.isFinite(a.get(watched)) || a.get(watched) !== b.get(watched)) return;
    const changed = outcomes.filter(({ id }) => Number.isFinite(a.get(id)) && Number.isFinite(b.get(id)) && a.get(id) !== b.get(id));
    if (!changed.length) return;
    const name = n => n.label || n.type;
    const what = changed.length === 1 ? name(changed[0]) + ' differs' : changed.length + ' other outcomes differ';
    box.querySelector('summary').textContent = what + ' at step ' + original.step;
    box.querySelector('ul').replaceChildren(...changed.map(n => {
      const li = document.createElement('li');
      li.textContent = name(n) + ': ';
      const value = document.createElement('strong');
      const x = a.get(n.id), y = b.get(n.id);
      const left = +x.toPrecision(7), right = +y.toPrecision(7);
      value.textContent = left === right ? x + ' → ' + y : left + ' → ' + right;
      li.appendChild(value);
      return li;
    }));
    box.hidden = false;
  }

  // Resource wires only. Use diagram order, including quiet links, so the
  // rows stay in place as the cursor moves. Distinguish parallel routes.
  _trialWires(id) {
    const wires = new Map(), counts = new Map();
    for (const c of this.diagram.connections.values()) {
      if (c.type !== ConnectionType.RESOURCE || (c.sourceId !== id && c.targetId !== id)) continue;
      const incoming = c.targetId === id;
      const other = this.diagram.nodes.get(incoming ? c.sourceId : c.targetId);
      const direction = c.sourceId === c.targetId ? 'Loop' : incoming ? 'In' : 'Out';
      const name = direction + ' · ' + (c.label || other.label || other.type);
      const n = (counts.get(name) || 0) + 1;
      counts.set(name, n);
      wires.set(c.id, n === 1 ? name : name + ' (' + n + ')');
    }
    return wires;
  }

  // While the trial is drawn on the canvas, follow a reading without
  // changing the editor selection. A running interactive node still fires.
  _trialNodeAt(pt, target) {
    if (!this._trialOnNodes || !this._overlay?.sample) return null;
    const badge = target?.closest?.('[data-trial-node]');
    if (badge) return badge.dataset.trialNode;
    const hit = this.renderer.hitTest(pt.x, pt.y);
    if (hit?.type !== 'node') return null;
    const node = this.diagram.nodes.get(hit.id);
    if (this.engine.running && node.activation === ActivationMode.INTERACTIVE) return null;
    const { series, at } = this._overlay.sample;
    return Number.isFinite(series.get(hit.id)?.[at]) ? hit.id : null;
  }

  _pickTrialOutcome(id) {
    const outcome = document.getElementById('try-outcome');
    if (outcome.value === id) return document.getElementById('try-plot').focus();
    outcome.value = id;
    // The path renderer transfers focus to the cursor when the run is ready.
    document.getElementById('try-paths').focus({ preventScroll: true });
    outcome.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Retain only the earliest unheld cohort and the amount already blocked.
  // A held batch's countdown is a retry, not a new due date.
  _trialDue(node, step) {
    let due = null, amount = 0, held = 0;
    for (const batch of node._queue || []) {
      if (batch.held) { held += batch.amount; continue; }
      const when = step + batch.stepsLeft;
      if (due == null || when < due) { due = when; amount = batch.amount; }
      else if (when === due) amount += batch.amount;
    }
    return { due, amount, held };
  }

  _showTrialDue(table, runs, at) {
    table.hidden = !runs[0].schedule;
    if (table.hidden) return;
    this._write(table.tHead.rows[0].cells[0], at ? 'After step ' + at : 'At reset');
    const rows = table.tBodies[0].rows;
    runs.forEach(({ schedule, step }, i) => {
      const sample = schedule[at];
      const missing = at > step ? 'Ended' : 'Not recorded';
      const next = sample?.due == null ? '—' : sample.amount + '\nstep ' + sample.due;
      this._write(rows[0].cells[i + 1], sample ? next : missing);
      this._write(rows[1].cells[i + 1], sample ? String(sample.held) : missing);
    });
  }

  _trialMovement(table, runs) {
    const body = table.tBodies[0], rows = [];
    body.replaceChildren();
    for (const [id, name] of runs[0].wires) {
      const row = body.insertRow(), label = document.createElement('th');
      label.scope = 'row';
      label.textContent = name;
      row.appendChild(label);
      rows.push({ id, cells: runs.map(() => row.insertCell()) });
    }
    return at => {
      // Reset is an initial condition, not a measured transfer interval.
      table.hidden = !at || !rows.length;
      table.parentElement.tabIndex = !table.hidden && rows.length > 3 ? 0 : -1;
      if (table.hidden) return;
      this._write(table.tHead.rows[0].cells[0], 'Moved at ' + at);
      for (const { id, cells } of rows) {
        runs.forEach(({ step, movement }, i) => {
          const totals = movement[at];
          const amount = totals ? (totals.get(id) ?? 0) : at > step ? 'Ended' : 'Not recorded';
          this._write(cells[i], String(amount));
        });
      }
    };
  }

  // A private cursor into the two completed runs. Moving it never changes
  // the comparison horizon, canvas replay or parameters.
  _trialPaths(box) {
    const toggle = box.querySelector('#try-paths'), chart = box.querySelector('#try-chart');
    const plot = chart.querySelector('#try-plot'), cursor = plot.querySelector('line');
    const labels = chart.querySelectorAll('span'), due = chart.querySelector('#try-due');
    let runs, limit, at, movement, expanded = false;
    const xAt = step => 4 + 232 * step / limit;
    const inspect = step => {
      if (!runs) return;
      at = Math.max(0, Math.min(limit, step));
      const x = xAt(at);
      cursor.setAttribute('x1', x);
      cursor.setAttribute('x2', x);
      labels[0].textContent = 'Step ' + at;
      runs.forEach(({ trace }, i) => {
        const value = at < trace.length ? Number(trace[at].toPrecision(7)) : 'ended at ' + (trace.length - 1);
        labels[i + 1].textContent = (i ? 'Preview ' : 'Original ') + value;
      });
      if (box.querySelector('#try-canvas')) {
        this._trialPoint = { at, series: runs[1].series, end: runs[1].step };
        this._showSources();
      }
      movement(at);
      this._showTrialDue(due, runs, at);
      plot.setAttribute('aria-valuenow', at);
      plot.setAttribute('aria-valuetext', Array.from(labels, l => l.textContent).join(', '));
    };
    const draw = () => {
      // Keep the controls below the chart still during a new comparison.
      chart.hidden = !expanded;
      chart.style.visibility = runs ? '' : 'hidden';
      toggle.setAttribute('aria-expanded', String(expanded));
      if (chart.hidden || !runs) {
        movement = null;
        this._trialPoint = null;
        if (chart.hidden || toggle.disabled) this._trialOnNodes = false;
        this._showSources();
        return;
      }
      const all = runs.flatMap(r => r.trace);
      const lo = Math.min(...all), hi = Math.max(...all);
      const scale = Number.isFinite(hi - lo) ? 1 : 2;
      const y = v => hi === lo ? 40 : 74 - 68 * ((v / scale - lo / scale) / (hi / scale - lo / scale));
      plot.querySelectorAll('polyline').forEach((line, i) => {
        const { trace, step } = runs[i];
        line.setAttribute('points', trace.map((v, j) => xAt(j) + ',' + y(v)).join(' '));
        const end = line.nextElementSibling;
        end.setAttribute('cx', xAt(step));
        end.setAttribute('cy', y(trace[step]));
      });
      movement = this._trialMovement(chart.querySelector('#try-movement'), runs);
      plot.setAttribute('aria-valuemax', limit);
      inspect(at);
    };
    toggle.onclick = () => { expanded = !expanded; draw(); };
    const point = e => {
      const rect = plot.getBoundingClientRect();
      const x = 240 * (e.clientX - rect.left) / rect.width;
      inspect(Math.round(limit * (x - 4) / 232));
    };
    plot.onpointerdown = e => {
      if (e.button !== 0) return;
      plot.focus();
      plot.setPointerCapture(e.pointerId);
      point(e);
    };
    plot.onpointermove = e => { if (plot.hasPointerCapture(e.pointerId)) point(e); };
    plot.onkeydown = e => {
      const next = { Home: 0, End: limit, ArrowLeft: at - 1, ArrowRight: at + 1,
        ArrowDown: at - 1, ArrowUp: at + 1, PageDown: at - 10, PageUp: at + 10 }[e.key];
      if (typeof next !== 'number') return;
      e.preventDefault();
      e.stopPropagation();
      inspect(next);
    };
    return (pair, horizon) => {
      runs = pair;
      toggle.disabled = !runs && !horizon;
      if (runs) {
        if (at == null || at === limit) at = horizon;
        limit = horizon;
      }
      draw();
      if (runs && expanded && document.activeElement === toggle) plot.focus();
    };
  }

  // Stepping is a local way to play this slider, never a type or a clamp
  // on the authored parameter. Changing modes must not change the trial.
  _trialSlider(header, slider, key, start, onValue) {
    const radius = Math.abs(start) || 10;
    const fine = tick => {
      const v = tick ? Number((start + radius * (tick / 100)).toPrecision(12)) : start;
      return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, v));
    };
    let value = start, mode = 'Fine', stops;
    const buttons = [];
    const show = () => {
      slider.setAttribute('aria-valuetext', String(value));
      for (const button of buttons) {
        const kind = button.dataset.mode;
        button.setAttribute('aria-pressed', String(kind === mode));
        button.disabled = kind === 'Whole' ? !Number.isInteger(value)
          : kind === '0/1' && value !== 0 && value !== 1;
      }
      onValue(value);
    };
    const choose = kind => {
      if (mode === kind) return;
      mode = kind;
      if (mode === 'Fine') {
        // A whole number can fall between two original fine ticks (e.g.
        // 8 from a start of 7). Keep that exact extra stop until we leave.
        stops = Array.from({ length: 201 }, (_, i) => fine(i - 100));
        if (!stops.includes(value)) {
          stops.push(value);
          stops.sort((a, b) => a - b);
        }
        slider.min = -100;
        slider.max = stops.length - 101;
        slider.value = stops.indexOf(value) - 100;
      } else {
        slider.min = mode === 'Whole' ? start - radius : 0;
        slider.max = mode === 'Whole' ? start + radius : 1;
        slider.value = value;
      }
      show();
    };
    // Offer only grids that include the original setting and remain exact
    // within the preview's twelve significant digits.
    if (Number.isInteger(start) && radius * 2 < 1e12) {
      const group = document.createElement('div');
      group.className = 'trial-steps';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Slider steps for ' + key);
      for (const kind of ['Fine', 'Whole', '0/1']) {
        if (kind === '0/1' && start !== 0 && start !== 1) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mode = kind;
        button.textContent = kind;
        button.setAttribute('aria-label', key + ': ' + (kind === '0/1' ? '0 or 1' : kind + ' steps'));
        button.onclick = () => choose(kind);
        buttons.push(button);
        group.append(button);
      }
      header.classList.add('trial-heading');
      header.append(group);
    }
    slider.addEventListener('input', () => {
      const tick = slider.valueAsNumber;
      value = mode === 'Fine' ? (stops ? stops[tick + 100] : fine(tick)) : tick;
      show();
    });
    show();
  }

  // A preview lives only in this panel. No parameter edits reach the diagram
  // until Apply, and navigating away cancels any pending work.
  _previewParams(panel, outcomes, fromCanvas = false) {
    const base = this.diagram.toJSON();
    base.seed ||= 'preview';
    panel.replaceChildren();
    this._title(panel, 'Try settings', 'params');
    const box = document.createElement('div');
    panel.appendChild(box);
    box.className = 'param-preview';
    box.addEventListener('change', e => e.stopPropagation());
    this._readout(box, [['Seed', () => base.seed]]);
    if (this._docked) box.querySelector('.sim-meta').insertAdjacentHTML('beforeend',
      '<div class="sim-meta-row"><span>Canvas</span><b id="try-canvas"></b></div>');
    box.insertAdjacentHTML('beforeend', `
      <div class="prop-row"><label for="try-outcome">Outcome</label><select id="try-outcome"></select></div>
      <div class="prop-row inline-row"><label for="try-steps">Steps from reset</label>
        <input id="try-steps" type="number" value="50" min="1" max="1000"></div>
      <output aria-live="polite"></output>
      <button type="button" id="try-paths" aria-expanded="false" aria-controls="try-chart">Trial over time</button>
      <div id="try-chart" hidden>
        <div><span></span><span></span><span></span></div>
        <svg id="try-plot" tabindex="0" role="slider" aria-label="Inspect trial step" aria-valuemin="0"
             viewBox="0 0 240 80" preserveAspectRatio="none">
          <g><polyline/><circle r="3"/></g>
          <g><polyline/><circle r="3"/></g>
          <line y1="0" y2="80"/>
        </svg>
        <table id="try-due" class="try-readings" aria-label="Delay batches at trial cursor" hidden>
          <thead><tr><th scope="col">In transit</th><th scope="col">Original</th><th scope="col">Preview</th></tr></thead>
          <tbody>
            <tr><th scope="row">Next due</th><td></td><td></td></tr>
            <tr><th scope="row">Waiting for room</th><td></td><td></td></tr>
          </tbody>
        </table>
        <section class="try-transfers" aria-label="Transfers">
          <table id="try-movement" class="try-readings" aria-label="Resource transfers at trial cursor" hidden>
            <thead><tr><th scope="col">Moved</th><th scope="col">Original</th><th scope="col">Preview</th></tr></thead>
            <tbody></tbody>
          </table>
        </section>
      </div>
      <details class="param-diff" hidden>
        <summary aria-live="polite"></summary>
        <div>Original → Preview</div>
        <ul></ul>
      </details>
      <div class="prop-row inline-row">
        <button class="btn btn-primary" title="Keeps the controls, not the assumptions. The run goes back to step 0." disabled>Apply to model</button>
        <button class="btn">Discard</button>
      </div>`);
    const outcome = box.querySelector('#try-outcome');
    outcomes.forEach((n, i) => outcome.add(new Option((i + 1) + '. ' + (n.label || n.type), n.id)));
    const steps = box.querySelector('#try-steps');
    if (this._selectedType === 'node' && this._selCount === 1 && outcomes.some(n => n.id === this._selectedId)) {
      outcome.value = this._selectedId;
      // Replay indices need not be step numbers. Only borrow the horizon:
      // these previews start at reset, not at the current run's state.
      const at = this._scrubIndex == null ? this.engine.step : this.engine.history[this._scrubIndex]?.step;
      if (at !== 0) steps.value = at > 0 && at <= Number(steps.max) ? String(at) : '';
    }
    const result = box.querySelector('output');
    const diff = box.querySelector('.param-diff');
    const paths = this._trialPaths(box);
    const [apply, discard] = box.querySelectorAll('button.btn');
    const values = { ...base.params };
    const roles = new Map();
    for (const [key, start] of Object.entries(values)) {
      this._section(box, key);
      const row = document.createElement('div');
      row.className = 'prop-row';
      row.innerHTML = `<div class="prop-row inline-row"><select><option>Control</option><option>Assumption</option></select>
        <span></span></div><input type="range" min="-100" max="100" value="0">`;
      const role = row.querySelector('select');
      role.setAttribute('aria-label', 'Role of ' + key);
      roles.set(key, role);
      const slider = row.querySelector('input');
      const label = row.querySelector('span');
      slider.setAttribute('aria-label', 'Try ' + key);
      this._trialSlider(box.lastElementChild, slider, key, start, value => {
        values[key] = value;
        label.textContent = start + ' → ' + value;
      });
      box.appendChild(row);
    }

    // Split long comparisons across frames. Superseded previews never
    // publish their results, even if a slider moves during the second run.
    let frame;
    const preview = () => {
      cancelAnimationFrame(frame);
      paths(null, steps.validity.valid && steps.valueAsNumber);
      diff.hidden = true;
      apply.disabled = true;
      if (!steps.value || !steps.validity.valid) {
        result.textContent = 'Choose 1 to 1000 steps.';
        return;
      }
      const changed = Object.entries(values).filter(([k, v]) => v !== base.params[k]);
      const controls = changed.filter(([k]) => !roles.get(k).selectedIndex);
      const cases = [['Original', base.params], ['Preview', values]];
      if (controls.length && controls.length < changed.length) {
        cases.push(['Controls only', { ...base.params, ...Object.fromEntries(controls) }]);
      }
      const readings = [], endpoints = [];
      const limit = steps.valueAsNumber;
      result.textContent = 'Comparing…';
      // Bound the extra preview samples to 128 × 1001 numbers, even on a
      // large diagram. Prefer the watched node and its immediate neighbours.
      const series = new Map();
      if (box.querySelector('#try-canvas')) {
        const maxSeries = 128;
        let ids = outcomes.map(n => n.id);
        if (ids.length > maxSeries) {
          const nearby = new Set();
          for (const wire of this.diagram.connections.values()) {
            if (wire.sourceId === outcome.value) nearby.add(wire.targetId);
            if (wire.targetId === outcome.value) nearby.add(wire.sourceId);
          }
          nearby.delete(outcome.value);
          ids = [outcome.value, ...ids.filter(id => nearby.has(id))].slice(0, maxSeries);
        }
        for (const id of ids) series.set(id, new Float64Array(limit + 1));
      }
      const wires = this._trialWires(outcome.value);
      let engine, valuesByStep, movement, schedule;
      const record = () => {
        const watched = engine.diagram.nodes.get(outcome.value);
        valuesByStep?.push(watched.chartValue);
        if (schedule) schedule[engine.step] = this._trialDue(watched, engine.step);
        if (readings.length === 1) {
          for (const [id, trace] of series) trace[engine.step] = engine.diagram.nodes.get(id).chartValue;
        }
      };
      const advance = () => {
        if (!box.isConnected) return;
        if (!engine) {
          const copy = new Diagram();
          // Constructors allocate temporary IDs before loading the authored IDs.
          const seq = _idSeq;
          try { copy.loadJSON(structuredClone(base)); } finally { _idSeq = seq; }
          copy.params = { ...cases[readings.length][1] };
          engine = new SimEngine(copy);
          movement = [];
          // Capture before history decimation. An empty map means observed
          // inactivity; an absent step is never evidence of zero movement.
          if (wires.size && readings.length < 2) engine.onStep = (step, _, transfers) => {
            if (step) movement[step] = ComparisonSession.wireTotals(wires, transfers);
          };
          engine.reset();
          engine._checkEnd();
          // Keep the watched value and delay summary before history thinning.
          // Controls only is not a third cursor reading.
          valuesByStep = readings.length < 2 ? [] : null;
          schedule = valuesByStep && copy.nodes.get(outcome.value).type === NodeType.DELAY ? [] : null;
          record();
        }
        const until = performance.now() + 10;
        while (!engine.ended && engine.step < limit) {
          engine.doStep();
          record();
          if (performance.now() > until) { frame = requestAnimationFrame(advance); return; }
        }
        // Reuse the completed runs; Controls only is not the staged preview.
        if (endpoints.length < 2) endpoints.push({
          step: engine.step, trace: valuesByStep, wires, movement, schedule, series: endpoints.length === 1 ? series : null,
          values: new Map(outcomes.map(n => [n.id, engine.diagram.nodes.get(n.id).chartValue])),
        });
        const v = engine.diagram.nodes.get(outcome.value).chartValue;
        const reading = Number(v.toPrecision(7)) + ' at step ' + engine.step;
        readings.push(cases[readings.length][0] + ': ' + reading);
        if (readings.length < cases.length) {
          engine = null;
          frame = requestAnimationFrame(advance);
          return;
        }
        result.textContent = readings.join('\n');
        paths(endpoints, limit);
        this._otherOutcomes(diff, outcomes, outcome.value, ...endpoints);
        apply.disabled = !controls.length;
        apply.onclick = () => {
          if (base.meta.modified !== this.diagram.meta.modified) {
            this._toast('The model changed. Try the settings again.');
            this._renderProps();
            return;
          }
          for (const [k, value] of controls) this.diagram.params[k] = value;
          const ran = this.engine.step;
          document.getElementById('btn-reset').click();
          this._commit();
          this._toast((controls.length === 1 ? `${controls[0][0]} is now ${controls[0][1]}` : `${controls.length} parameters changed`) + (ran ? '. Run back at step 0' : ''));
          document.getElementById('try-settings')?.focus();
        };
      };
      frame = requestAnimationFrame(advance);
    };
    box.addEventListener('input', preview);
    discard.onclick = () => {
      if (!fromCanvas) return this._renderPropsFocused(() => document.getElementById('try-settings'));
      this._closeFeature();
      document.getElementById('dock-preview').focus();
    };
    this._showDock();
    outcome.focus();
    preview();
  }

  // Live variables readout (populated during a simulation run).
  // Where each resource colour enters (faucets) and leaves (sinks) the
  // economy over the current run, per step. Redrawn every step while open.
  _faucetsPanel(panel) {
    const rep = faucetSinkReport(this.diagram, this.engine.ledger, this.engine.step);
    if (!rep.length) {
      const p = document.createElement('p');
      p.className = 'props-empty';
      p.textContent = 'Run the simulation to see where resources come from and go.';
      panel.appendChild(p);
      return;
    }
    const num = v => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));
    const signed = v => (v > 0 ? '+' : '') + num(v);
    for (const g of rep) {
      const head = document.createElement('div');
      head.className = 'props-sec';
      const sw = document.createElement('span');
      sw.className = 'fs-swatch';
      // Hex only: the colour comes from the loaded diagram.
      if (/^#[0-9a-f]{3,8}$/i.test(g.color)) sw.style.background = g.color;
      head.append(sw, resourceLabel(g));
      if (!g.name) head.title = g.color;
      panel.appendChild(head);
      const table = document.createElement('table');
      table.className = 'fs-table';
      const row = (label, value, share, cls = '') => {
        const tr = document.createElement('tr');
        if (cls) tr.className = cls;
        const a = document.createElement('td'); a.textContent = label;
        const b = document.createElement('td'); b.className = 'fs-num'; b.textContent = value;
        const c = document.createElement('td'); c.className = 'fs-num'; c.textContent = share;
        tr.append(a, b, c);
        table.appendChild(tr);
      };
      const pct = v => `${Math.round(v * 100)}%`;
      for (const f of g.faucets) row(f.label, signed(f.perStep), pct(f.share));
      for (const f of g.sinks) row(f.label, signed(-f.perStep), pct(f.share));
      const trend = g.net > 0 ? 'inflating' : g.net < 0 ? 'deflating' : 'balanced';
      row('Net', signed(g.netPerStep), trend, 'fs-net');
      panel.appendChild(table);
    }
  }

  _liveVarsReadout(panel) {
    const vars = Object.entries(this.diagram.variables);
    if (!vars.length) {
      const p = document.createElement('p');
      p.className = 'props-empty';
      p.textContent = 'No variables yet. Run the simulation or add a parameter.';
      panel.appendChild(p);
      return;
    }
    // A variable published by a node (register output, named state connection)
    // has a history series to sparkline; parameters and custom vars may not.
    const seriesNodeId = (name) => {
      for (const n of this.diagram.nodes.values())
        if (n.type === NodeType.REGISTER && n.label === name) return n.id;
      for (const c of this.diagram.connections.values())
        if (c.type === ConnectionType.STATE && c.variableName === name) return c.sourceId;
      return null;
    };
    const hist = this.engine.history || [];
    for (const [k, v] of vars) {
      const row = document.createElement('div');
      row.className = 'watch-row';
      const kl = document.createElement('span');
      kl.className = 'watch-name';
      kl.textContent = k;
      row.appendChild(kl);

      // 64×18 sparkline when the variable has a recorded series.
      const nid = seriesNodeId(k);
      if (nid && hist.length >= 2) {
        const cv = document.createElement('canvas');
        cv.width = 64; cv.height = 18;
        cv.className = 'watch-spark';
        const vals = hist.map(h => h.snap[nid] ?? 0);
        const min = Math.min(...vals), max = Math.max(...vals);
        const ctx = cv.getContext('2d');
        ctx.strokeStyle = accentColor(); ctx.lineWidth = 1;
        ctx.beginPath();
        vals.forEach((val, i) => {
          const x = (i / (vals.length - 1)) * 63 + 0.5;
          const y = max - min < 1e-9 ? 9 : 16.5 - ((val - min) / (max - min)) * 15;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        row.appendChild(cv);
      }

      const vl = document.createElement('span');
      vl.className = 'watch-val';
      vl.textContent = typeof v === 'number' ? String(+v.toFixed(3)) : String(v);
      row.appendChild(vl);
      panel.appendChild(row);
    }
  }

  _playerProfiles(panel, ai) {
    const profiles = ai.profiles || [];
    const current = profiles[ai.active - 1];
    const refresh = () => { this._renderProps(); this._commit(); };
    const select = this._select2(panel, 'Profile', ['0', ...profiles.map((_, i) => String(i + 1))],
      String(ai.active || 0), v => {
        if (+v) ai.active = +v;
        else delete ai.active;
        refresh();
      });
    select.options[0].textContent = 'Default';
    profiles.forEach((p, i) => { select.options[i + 1].textContent = p.name || 'Profile ' + (i + 1); });
    if (current) {
      this._field(panel, 'Name', 'text', current.name, v => {
        current.name = v;
        select.selectedOptions[0].textContent = v || 'Profile ' + ai.active;
      });
    }
    const copy = document.createElement('button');
    copy.className = 'btn var-add-btn';
    copy.textContent = 'Copy as new profile';
    copy.onclick = () => {
      const rules = this.diagram.playerRules.map(r => ({ ...r }));
      ai.profiles = profiles;
      ai.active = profiles.push({ name: 'Profile ' + (profiles.length + 1), rules });
      refresh();
    };
    panel.appendChild(copy);
    if (current) {
      const remove = document.createElement('button');
      remove.className = 'btn var-add-btn';
      remove.textContent = 'Delete profile';
      remove.onclick = () => {
        profiles.splice(ai.active - 1, 1);
        delete ai.active;
        refresh();
      };
      panel.appendChild(remove);
    }
  }

  _playerDecisionText(rule) {
    const d = this.engine.playerDecisions.get(rule);
    if (!d || this._scrubIndex != null) return '';
    const read = d.every != null ? `every ${d.every} step${d.every === 1 ? '' : 's'}`
      : d.percent != null ? `read ${d.value} before transfers · ${+d.percent.toFixed(2)}% chance`
      : `${d.name || 'Variable'} ${d.missing ? 'undefined, used 0' : '= ' + d.value} before transfers · test ${d.op} ${d.threshold}`;
    const wire = d.wire ? ` Wire → ${d.wire.to}: ${d.wire.amount} this step.` + this._skippedWireChance(d.wire.skippedChance) : '';
    return `Step ${d.step}: ${read}. ${d.attempt ? 'Attempted' : 'Skipped'}.${wire}`;
  }

  _goalRule(box, rule) {
    const nodes = [...this.diagram.nodes.values()];
    const ids = nodes.map(n => n.id);
    const goal = this._select2(box, 'Watch', ['', ...ids], ids.includes(rule.goalId) ? rule.goalId : '', v => {
      rule.goalId = v;
    });
    goal.options[0].textContent = rule.goalId ? '(node deleted)' : 'Choose a node';
    goal.options[0].disabled = true;
    nodes.forEach((n, j) => { goal.options[j + 1].textContent = n.label || n.type; });

    const target = this._field(box, 'Target', 'number', rule.target, v => { rule.target = Number(v); });
    target.step = 'any';
    const chance = this._field(box, 'Base %', 'number', rule.chance, v => {
      rule.chance = Math.min(100, Math.max(0, Number(v)));
    });
    chance.min = 0; chance.max = 100; chance.step = 'any';
    chance.onchange = () => { chance.value = rule.chance; };
  }

  _diagramAI(panel) {
    const ai = this.diagram.aiPlayer || (this.diagram.aiPlayer = { enabled: false, rules: [] });
    this._checkRow(panel, 'Enabled', ai.enabled, v => { ai.enabled = v; this._commit(); });
    this._playerProfiles(panel, ai);
    const rules = this.diagram.playerRules;

    const interactives = [...this.diagram.nodes.values()]
      .filter(n => n.activation === ActivationMode.INTERACTIVE);
    if (!interactives.length) {
      this._info(panel, 'No interactive nodes to play yet.');
    }

    rules.forEach((rule, i) => {
      const box = document.createElement('div');
      box.className = 'ai-rule';

      // Target node (dropdown of interactive nodes).
      const nodeRow = document.createElement('div'); nodeRow.className = 'prop-row';
      const nl = document.createElement('label'); nl.textContent = 'Node';
      const ns = document.createElement('select');
      // Rendering must not write to the model: a rule without a target only
      // *displays* the first interactive node; the model is assigned on
      // change, which commits (mutating here would drift undo snapshots).
      const shownId = rule.nodeId || (interactives[0] && interactives[0].id);
      // The rule's target can go away: the node is deleted, or its activation is
      // switched off interactive. The dropdown then fell back to displaying the
      // first interactive node, so the panel claimed the rule was wired to a
      // node it has nothing to do with while the rule silently never fired.
      const targetGone = !!rule.nodeId && !interactives.some(n => n.id === rule.nodeId);
      if (targetGone) {
        // Shown but not choosable. As a real option it could be picked, which
        // cleared the rule's target to '' and made the next render fall back to
        // displaying the first interactive node with no warning: exactly the
        // misleading state this placeholder exists to prevent.
        const o = document.createElement('option');
        o.value = ''; o.textContent = '(node deleted)';
        o.selected = true; o.disabled = true;
        ns.appendChild(o);
      }
      for (const n of interactives) {
        const o = document.createElement('option');
        o.value = n.id; o.textContent = n.label || n.type;
        if (!targetGone && n.id === shownId) o.selected = true;
        ns.appendChild(o);
      }
      ns.addEventListener('change', () => { rule.nodeId = ns.value; this._commit(); });
      nodeRow.appendChild(nl); nodeRow.appendChild(ns); box.appendChild(nodeRow);
      if (targetGone) {
        this._info(box, 'Never fires: that node is gone or not interactive. Pick another.');
      }

      // Firing mode.
      const modeRow = document.createElement('div'); modeRow.className = 'prop-row';
      const ml = document.createElement('label'); ml.textContent = 'When';
      const ms = document.createElement('select');
      for (const [v, t] of [['interval', 'Every N steps'], ['condition', 'Condition'], ['goal', 'Toward target']]) {
        const o = document.createElement('option');
        o.value = v; o.textContent = t;
        if (v === (rule.mode || 'interval')) o.selected = true;
        ms.appendChild(o);
      }
      ms.addEventListener('change', () => {
        rule.mode = ms.value;
        if (rule.mode === 'goal') {
          rule.target ??= 10;
          rule.chance ??= 100;
        }
        this._renderProps(); this._commit();
      });
      modeRow.appendChild(ml); modeRow.appendChild(ms); box.appendChild(modeRow);

      if (rule.mode === 'goal') {
        this._goalRule(box, rule);
      } else if (rule.mode === 'condition') {
        this._field(box, 'Variable', 'text', rule.condVar || '', v => { rule.condVar = v; }, 'variable name');
        const opRow = document.createElement('div'); opRow.className = 'prop-row inline-row';
        const ol = document.createElement('label'); ol.textContent = 'Op';
        const op = document.createElement('select');
        for (const o of ['>', '>=', '<', '<=', '==', '!=']) {
          const e = document.createElement('option');
          e.value = o; e.textContent = o;
          if (o === (rule.condOp || '>=')) e.selected = true;
          op.appendChild(e);
        }
        op.addEventListener('change', () => { rule.condOp = op.value; this._commit(); });
        const val = document.createElement('input');
        val.type = 'number'; val.value = rule.condValue ?? 0; val.style.width = '70px'; val.style.flex = 'none';
        val.addEventListener('input', () => { rule.condValue = parseFloat(val.value) || 0; });
        opRow.appendChild(ol); opRow.appendChild(op); opRow.appendChild(val); box.appendChild(opRow);
      } else {
        this._field(box, 'Every', 'number', rule.every || 1,
          v => { rule.every = Math.max(1, parseInt(v) || 1); }, 'steps');
      }

      const status = document.createElement('p');
      status.className = 'props-info';
      status.dataset.decision = i;
      status.textContent = this._playerDecisionText(rule);
      box.appendChild(status);

      const delRow = document.createElement('div'); delRow.className = 'prop-row';
      const del = document.createElement('button');
      del.textContent = 'Delete rule'; del.className = 'btn'; del.style.flex = '1';
      del.addEventListener('click', () => { rules.splice(i, 1); this._renderProps(); this._commit(); });
      delRow.appendChild(del); box.appendChild(delRow);

      panel.appendChild(box);
    });

    const add = document.createElement('button');
    add.textContent = '+ Add rule'; add.className = 'btn var-add-btn';
    add.disabled = !interactives.length;
    add.addEventListener('click', () => {
      // A rule only fires while the player is enabled; the first rule turns it
      // on, or it silently did nothing until "Enabled" was found and ticked.
      if (!rules.length) ai.enabled = true;
      rules.push({
        nodeId: interactives[0] ? interactives[0].id : '',
        mode: 'interval', every: 5, condVar: '', condOp: '>=', condValue: 0,
      });
      this._renderProps(); this._commit();
    });
    panel.appendChild(add);
  }

  // Custom variables editor (diagram panel). Four kinds:
  //   interval — any number between min and max (random)
  //   array    — one of a comma-separated list of numbers (random)
  //   dice     — XdY notation (random)
  //   math     — a math.js formula over the shared variables
  // The random kinds pick a distribution (uniform / gaussian); all pick an
  // update rhythm ('step' = fresh value every step, 'play' = per Run press).
  _customVarsEditor(panel) {
    const vars = this.diagram.customVars;
    const KINDS = ['interval', 'array', 'dice', 'table', 'math'];
    const KIND_LABELS = { interval: 'Interval', array: 'Array', dice: 'Dice', table: 'Table', math: 'Math ƒ' };
    const fmtVal = v => isFinite(v) ? (Number.isInteger(v) ? String(v) : parseFloat(v.toFixed(4)).toString()) : 'n/a';

    const mkChipGroup = (choices, current, onChange) => {
      const grp = document.createElement('div');
      grp.className = 'var-chip-group';
      for (const [v, label] of choices) {
        const chip = document.createElement('button');
        chip.className = 'var-chip' + (v === current ? ' active' : '');
        chip.textContent = label;
        chip.addEventListener('click', () => {
          grp.querySelectorAll('.var-chip').forEach(c => c.classList.toggle('active', c === chip));
          onChange(v);
        });
        grp.appendChild(chip);
      }
      return grp;
    };

    vars.forEach((rv, i) => {
      const card = document.createElement('div');
      card.className = 'var-card';

      // Value readout element created early so resample() can reference it.
      const valOut = document.createElement('div');
      valOut.className = 'var-value-display';
      valOut.textContent = fmtVal(rv.value);
      const resample = () => { rv.value = sampleCustomVar(rv, this.diagram.variables); valOut.textContent = fmtVal(rv.value); };

      // ── Header: name + delete ────────────────────────────────────────────
      const header = document.createElement('div');
      header.className = 'var-card-header';

      const name = document.createElement('input');
      name.type = 'text'; name.value = rv.name; name.placeholder = 'variable name';
      name.className = 'var-name-input';
      name.addEventListener('blur', () => {
        const nk = name.value.trim();
        if (!nk || !VALID_IDENT.test(nk)) { name.value = rv.name; return; }
        // Both rows survive here, but the shared store keeps one value for the
        // name, so the duplicate silently shadows the other at run time.
        if (this._nameTaken(nk, rv.name) || (rv.kind === 'series' &&
            (['step', '__proto__', '__prev'].includes(nk) ||
             tableFields({ ...rv, name: nk }).some(([key]) => this._nameTaken(key, rv.name))))) {
          name.value = rv.name;
          this._toast(`"${nk}" is already used by another parameter or variable.`);
          return;
        }
        if (nk !== rv.name) {
          rv.name = nk; this._commit();
          if (rv.kind === 'series') this._renderProps();
        }
      });

      const del = document.createElement('button');
      del.className = 'btn var-delete-btn'; del.title = 'Remove variable';
      del.setAttribute('aria-label', 'Remove variable');
      del.appendChild(this._faIcon('xmark'));
      del.addEventListener('click', () => { vars.splice(i, 1); this._renderProps(); this._commit(); });

      header.appendChild(name); header.appendChild(del);
      card.appendChild(header);

      if (rv.kind === 'series') {
        name.setAttribute('aria-label', 'Series name');
        this._stepSeriesEditor(card, rv);
        panel.appendChild(card);
        return;
      }

      // ── Kind tabs ────────────────────────────────────────────────────────
      const tabs = document.createElement('div');
      tabs.className = 'var-kind-tabs';
      for (const k of KINDS) {
        const tab = document.createElement('button');
        tab.className = 'var-kind-tab' + (rv.kind === k ? ' active' : '');
        tab.textContent = KIND_LABELS[k];
        tab.addEventListener('click', () => {
          if (rv.kind === k) return;
          rv.kind = k;
          if (k === 'table' && !Array.isArray(rv.rows)) Object.assign(rv, parseTableSpec('a b; 1 2; 3 4'));
          rv.value = sampleCustomVar(rv, this.diagram.variables);
          this._renderProps(); this._commit();
        });
        tabs.appendChild(tab);
      }
      card.appendChild(tabs);

      // ── Body: kind-specific input ────────────────────────────────────────
      const body = document.createElement('div');
      body.className = 'var-body';

      if (rv.kind === 'math') {
        const lbl = document.createElement('div');
        lbl.className = 'var-field-label'; lbl.textContent = 'Formula';
        const f = document.createElement('input');
        f.type = 'text'; f.className = 'var-wide-input';
        f.value = rv.formula || '';
        f.placeholder = 'e.g. round(gold * 0.1) + max(2, level)';
        f.addEventListener('input', () => {
          const valid = !f.value.trim() || validateFormula(f.value);
          f.classList.toggle('invalid', !valid);
          if (valid) { rv.formula = f.value.trim(); resample(); }
        });
        body.appendChild(lbl); body.appendChild(f);
      } else if (rv.kind === 'table') {
        // One row is drawn per update, weighted, and each column is published
        // as name_column; the variable itself holds the row number.
        const lbl = document.createElement('div');
        lbl.className = 'var-field-label';
        lbl.textContent = `Columns; rows (xN weights). Formulas read ${rv.name || 'name'}_column`;
        const tbl = document.createElement('textarea');
        tbl.className = 'var-wide-input'; tbl.rows = 4;
        tbl.setAttribute('aria-label', 'Table');
        tbl.value = tableSpecText(rv);
        tbl.placeholder = 'attr skill d; 6 4 2 x3; 4 0 1';
        tbl.addEventListener('input', () => {
          let spec = null;
          try { spec = parseTableSpec(tbl.value); } catch { /* shown as invalid */ }
          tbl.classList.toggle('invalid', !spec);
          if (spec) { Object.assign(rv, spec); resample(); }
        });
        tbl.addEventListener('change', () => this._commit());
        body.appendChild(lbl); body.appendChild(tbl);
      } else if (rv.kind === 'array') {
        const lbl = document.createElement('div');
        lbl.className = 'var-field-label'; lbl.textContent = 'Values (comma-separated)';
        const arr = document.createElement('input');
        arr.type = 'text'; arr.className = 'var-wide-input';
        arr.value = (rv.values || []).join(', ');
        arr.placeholder = 'e.g. 1, 2, 5, 10';
        arr.addEventListener('input', () => {
          const tokens = arr.value.split(',').map(t => t.trim());
          const nums = tokens.map(parseFloat);
          const valid = tokens.length > 0 && tokens.every(t => t !== '') && nums.every(isFinite);
          arr.classList.toggle('invalid', !valid);
          if (valid) { rv.values = nums; resample(); }
        });
        body.appendChild(lbl); body.appendChild(arr);
      } else if (rv.kind === 'dice') {
        const lbl = document.createElement('div');
        lbl.className = 'var-field-label'; lbl.textContent = 'Dice notation';
        const dice = document.createElement('input');
        dice.type = 'text'; dice.className = 'var-wide-input';
        dice.value = rv.dice || '2d6';
        dice.placeholder = 'e.g. 2d6 or 3d10';
        dice.addEventListener('input', () => {
          const valid = /^\d+\s*d\s*\d+$/i.test(dice.value.trim());
          dice.classList.toggle('invalid', !valid);
          if (valid) { rv.dice = dice.value.trim(); resample(); }
        });
        body.appendChild(lbl); body.appendChild(dice);
      } else {
        const lbl = document.createElement('div');
        lbl.className = 'var-field-label'; lbl.textContent = 'Range';
        const row = document.createElement('div');
        row.className = 'var-range-row';
        const minEl = document.createElement('input');
        minEl.type = 'number'; minEl.value = rv.min ?? 0; minEl.className = 'var-range-num'; minEl.placeholder = 'min';
        const sep = document.createElement('span');
        sep.textContent = '→'; sep.className = 'var-range-sep';
        const maxEl = document.createElement('input');
        maxEl.type = 'number'; maxEl.value = rv.max ?? 10; maxEl.className = 'var-range-num'; maxEl.placeholder = 'max';
        const upd = () => {
          const lo = parseFloat(minEl.value), hi = parseFloat(maxEl.value);
          const valid = isFinite(lo) && isFinite(hi) && hi >= lo;
          minEl.classList.toggle('invalid', !valid);
          maxEl.classList.toggle('invalid', !valid);
          if (valid) { rv.min = lo; rv.max = hi; resample(); }
        };
        minEl.addEventListener('input', upd); maxEl.addEventListener('input', upd);
        row.appendChild(minEl); row.appendChild(sep); row.appendChild(maxEl);
        body.appendChild(lbl); body.appendChild(row);
      }
      card.appendChild(body);

      // ── Footer: dist chips + update chips + value display ────────────────
      const footer = document.createElement('div');
      footer.className = 'var-footer';

      if (rv.kind !== 'math') {
        const distGrp = mkChipGroup(
          [['uniform', 'uniform'], ['gaussian', 'gaussian']],
          rv.dist || 'uniform',
          v => { rv.dist = v; resample(); this._commit(); }
        );
        footer.appendChild(distGrp);
      }

      const updateGrp = mkChipGroup(
        [['step', 'per step'], ['play', 'on play']],
        rv.update || 'step',
        v => { rv.update = v; this._commit(); }
      );
      footer.appendChild(updateGrp);
      footer.appendChild(valOut);

      card.appendChild(footer);
      panel.appendChild(card);
    });

    const addBtn = document.createElement('button');
    addBtn.textContent = '+ Add variable';
    addBtn.className = 'btn var-add-btn';
    addBtn.addEventListener('click', () => {
      let k = 'var' + (vars.length + 1);
      while (vars.some(v => v.name === k)) k += '_';
      const rv = { name: k, kind: 'interval', min: 0, max: 10, values: [1, 2, 3], dice: '2d6', formula: '', dist: 'uniform', update: 'step', value: 0 };
      rv.value = sampleCustomVar(rv, this.diagram.variables);
      vars.push(rv);
      this._renderProps();
      this._commit();
    });
    panel.appendChild(addBtn);

    const addSeries = document.createElement('button');
    addSeries.className = 'btn var-add-btn';
    addSeries.textContent = '+ Add step series';
    addSeries.addEventListener('click', () => {
      const spec = parseSeriesSpec('step count; 0 ?');
      let name = 'Visits';
      while (this._nameTaken(name) || this._nameTaken(name + '_count') || this._nameTaken(name + '_count_known')) name += '_';
      vars.push({ name, kind: 'series', ...spec });
      this._renderProps(); this._commit();
      const input = [...document.querySelectorAll('#props-content textarea[data-series]')].at(-1);
      input?.focus(); input?.select();
    });
    panel.appendChild(addSeries);
    const file = document.createElement('button');
    file.className = 'btn var-add-btn';
    file.textContent = 'Import observations…';
    file.addEventListener('click', () => this._chooseObservations(file));
    panel.appendChild(file);

    if (this.diagram.linksBlocked) {
      this._section(panel, 'Links and embeds blocked', 'sharing');
      this._info(panel, 'Saved files still include the data');
    } else if (vars.some(v => v.kind === 'series')) {
      const block = document.createElement('button');
      block.className = 'btn var-add-btn';
      block.textContent = 'Block links and embeds';
      block.addEventListener('click', () => {
        this.diagram.meta.blockSharing = true;
        this._commit(); this._renderProps();
        this._toast('Links and embeds blocked for this diagram. Undo to reverse.');
      });
      panel.appendChild(block);
    }
  }

  _stepSeriesEditor(card, rv) {
    const body = document.createElement('div');
    body.className = 'var-body';
    const label = document.createElement('label');
    label.className = 'field-label';
    label.textContent = 'Step series · ? for missing';
    const input = document.createElement('textarea');
    input.dataset.series = '';
    input.className = 'var-wide-input';
    input.style.cssText = 'height:7em;font-family:var(--mono);resize:vertical';
    input.spellcheck = false;
    input.id = this._uid(); label.htmlFor = input.id;
    input.value = seriesText(rv, '\n');
    const error = document.createElement('div');
    error.setAttribute('role', 'alert');
    error.className = 'field-label';
    const preview = document.createElement('div');
    const hint = document.createElement('div');
    hint.className = 'field-label';
    hint.textContent = this.diagram.linksBlocked ? 'Included in saved files' : 'Included in files, links and embeds';
    let draft = null;
    const refresh = (data = rv) => {
      const at = () => this._scrubIndex == null ? this.engine.step : this.engine.history[this._scrubIndex]?.step;
      preview.replaceChildren();
      this._readout(preview, [
        [data === rv ? 'Step' : 'Preview', () => at() + (seriesRow(data, at()) ? ' · recorded' : ' · no row')],
        ...data.columns.map((col, i) => [rv.name + '_' + col, () => {
          const row = seriesRow(data, at());
          return row ? row[i + 1] ?? 'Missing' : '—';
        }]),
      ]);
    };
    input.addEventListener('input', () => {
      try {
        const spec = parseSeriesSpec(input.value);
        for (const [key] of tableFields({ ...rv, ...spec })) {
          if (this._nameTaken(key, rv.name)) throw new Error(key + ' is already in use');
        }
        draft = spec;
        input.classList.remove('invalid');
        input.setAttribute('aria-invalid', 'false');
        error.textContent = '';
        refresh(draft);
      } catch (err) {
        draft = null;
        refresh();
        input.classList.add('invalid');
        input.setAttribute('aria-invalid', 'true');
        error.textContent = err.message + ' · Showing last valid rows';
      }
    });
    // Only commit a complete edit. A valid prefix of an invalid paste
    // must never silently replace the previous records.
    input.addEventListener('change', () => {
      if (draft) { Object.assign(rv, draft); draft = null; refresh(); this._commit(); }
    });
    refresh();
    body.append(label, input, error, preview, hint);
    card.appendChild(body);
  }

  // Named resource types editor + live per-type totals (diagram panel).
  _resourceTypesEditor(panel) {
    const types = this.diagram.resourceTypes;
    types.forEach((t, i) => {
      const row = document.createElement('div');
      row.className = 'prop-row inline-row';
      const ni = document.createElement('input');
      ni.type = 'text'; ni.value = t.name; ni.placeholder = 'name'; ni.style.flex = '1';
      ni.setAttribute('aria-label', 'Resource type name');
      ni.addEventListener('input', () => { t.name = ni.value; this.renderer.render(); });
      ni.addEventListener('change', () => this._commit());
      const ci = document.createElement('input');
      ci.type = 'color'; ci.value = t.color || '#ffa726';
      ci.setAttribute('aria-label', `Color of ${t.name || 'this resource type'}`);
      ci.style.cssText = 'width:36px;height:28px;padding:1px;border-radius:4px;cursor:pointer;border:1px solid var(--border);background:none;flex:0 0 auto;';
      let iconRow = this._resourceIconRow(t);
      ci.addEventListener('input', () => {
        if (!this._recolorType(t, ci.value)) return;   // passing over a taken color on the way to another
        const fresh = this._resourceIconRow(t);
        iconRow.replaceWith(fresh); iconRow = fresh;
        this.renderer.render();
      });
      ci.addEventListener('change', () => {
        if (ci.value.toLowerCase() !== (t.color || '').toLowerCase()) {
          this._toast('Another resource already uses that color. Pick a different one.');
          ci.value = t.color;
        }
        this._commit();
      });
      const del = document.createElement('button');
      del.appendChild(this._faIcon('xmark'));
      del.setAttribute('aria-label', 'Delete resource type');
      del.className = 'btn';
      del.style.cssText = 'padding:2px 8px;flex-shrink:0;';
      del.addEventListener('click', () => { types.splice(i, 1); this._renderProps(); this._commit(); });
      row.appendChild(ni); row.appendChild(ci); row.appendChild(del);
      panel.appendChild(row);
      panel.appendChild(iconRow);
    });

    const add = document.createElement('button');
    add.textContent = '+ Add resource type'; add.className = 'btn var-add-btn';
    add.addEventListener('click', () => {
      const swatches = ['#ffd700', '#8d6e63', '#4caf50', '#42a5f5', '#ef5350', '#ab47bc', '#ff7043', '#26c6da'];
      const free = swatches.find(c => !this.diagram.usesColor(c));
      const spare = () => { let c; do c = '#' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0'); while (this.diagram.usesColor(c)); return c; };
      types.push({ name: 'Type ' + (types.length + 1), color: free || spare() });
      this._renderProps(); this._commit();
    });
    panel.appendChild(add);

    // Live per-type totals across the diagram.
    const tl = document.createElement('div');
    tl.className = 'chart-label'; tl.style.marginTop = '10px';
    tl.textContent = 'Totals held (live)';
    panel.appendChild(tl);
    const tot = document.createElement('div');
    tot.className = 'type-readout'; tot.id = 'diagram-totals';
    panel.appendChild(tot);
    this._fillTotals(tot);
  }

  // Give a type a new color and bring its resource along, everywhere it is kept.
  // Returns false, changing nothing, when the color already belongs to another
  // resource: merging the two could never be undone by recoloring back.
  _recolorType(t, color) {
    const from = (t.color || '').toLowerCase(), to = color.toLowerCase(), d = this.diagram;
    if (from === to) return true;
    if (to === '#ffa726' || to === DEFAULT_COLOR || d.usesColor(to)) return false;
    // Of two types sharing a color, the first is the one its units count as.
    const owns = from && d.resourceTypes.find(x => (x.color || '').toLowerCase() === from) === t;
    t.color = to;
    if (!owns) return true;
    d.recolorResource(from, to);
    this.engine.ledger = swapColor(this.engine.ledger, from, to);
    for (const cp of this._checkpoints) cp.state = swapColor(cp.state, from, to);
    for (const br of this._branches) br.diagram = swapColor(br.diagram, from, to);
    this.renderer.recolorFlow(from, to);
    return true;
  }

  // Icon picker under a resource type's row: none, a built-in, or the user's
  // own SVG file (stored as a data URL, see resourceIconProblem).
  _resourceIconRow(t) {
    const row = document.createElement('div');
    row.className = 'prop-row inline-row res-icon-row';
    const preview = document.createElement('span');
    preview.className = 'res-icon-preview';
    if (t.icon) preview.appendChild(resourceIconSvg(t.icon, t.color || DEFAULT_COLOR, 16));
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `Icon of ${t.name || 'this resource type'}`);
    const opt = (v, label) => { const o = document.createElement('option'); o.value = v; o.textContent = label; sel.appendChild(o); };
    opt('', 'No icon');
    for (const k of Object.keys(RESOURCE_ICONS)) opt(k, k[0].toUpperCase() + k.slice(1));
    const builtin = t.icon && Object.prototype.hasOwnProperty.call(RESOURCE_ICONS, t.icon);
    if (t.icon && !builtin) opt('custom', 'Your SVG');
    opt('upload', 'Upload SVG…');
    const current = t.icon ? (builtin ? t.icon : 'custom') : '';
    sel.value = current;
    sel.addEventListener('change', () => {
      const v = sel.value;
      sel.value = current;
      if (v === 'upload') { this._uploadResourceIcon(t); return; }
      if (v === 'custom') return;
      if (v) t.icon = v; else delete t.icon;
      this._renderProps(); this.renderer.render(); this._commit();
    });
    row.appendChild(preview); row.appendChild(sel);
    return row;
  }

  _uploadResourceIcon(t) {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.svg,image/svg+xml';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const text = await file.text();
      if (!/<svg[\s>]/i.test(text)) { this._toast('That file is not an SVG.'); return; }
      let bin = '';
      for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
      const icon = 'data:image/svg+xml;base64,' + btoa(bin);
      const bad = resourceIconProblem(icon);
      if (bad) { this._toast(bad[0].toUpperCase() + bad.slice(1) + '.'); return; }
      t.icon = icon;
      this._renderProps(); this.renderer.render(); this._commit();
    });
    input.click();
  }

  // One swatch + name + count row inside a per-type readout container.
  _typeRow(container, color, name, count) {
    const row = document.createElement('div');
    row.className = 'type-row';
    const icon = this.diagram.resourceTypeIcon(color);
    let sw;
    if (icon) {
      sw = resourceIconSvg(icon, color, 13);
      sw.classList.add('type-swatch-icon');
    } else {
      sw = document.createElement('span');
      sw.className = 'type-swatch';
      sw.style.background = color || 'transparent';
    }
    const nm = document.createElement('span');
    nm.className = 'type-name';
    nm.textContent = name;
    const ct = document.createElement('span');
    ct.className = 'type-count';
    ct.textContent = String(count);
    row.appendChild(sw); row.appendChild(nm); row.appendChild(ct);
    container.appendChild(row);
  }

  // Per-type holdings for a single node (its colorMap, named where possible).
  _fillHoldings(container, node) {
    container.innerHTML = '';
    if (this._scrubIndex != null && node.type === NodeType.POOL) {
      container.textContent = 'Holdings by type not recorded.';
      return;
    }
    if (node.type === NodeType.SOURCE && !node.limited) {
      const color = node.resourceColor || DEFAULT_COLOR;
      this._typeRow(container, color, this.diagram.resourceTypeName(color) || this.diagram.resourceOrigin(color), '∞');
      return;
    }
    const entries = Object.entries(node.colorMap || {}).filter(([, c]) => c > 0);
    if (!entries.length) { container.innerHTML = '<p class="props-info">Empty.</p>'; return; }
    for (const [color, count] of entries) {
      this._typeRow(container, color, this.diagram.resourceTypeName(color) || this.diagram.resourceOrigin(color), count);
    }
  }

  // Live queue metrics (throughput, waiting time, peak line). Refreshed each
  // step from the queue's runtime fields; "n/a" until the first unit is served.
  _fillQueueMetrics(container, node) {
    const inService = (node._procs || []).length;
    const waiting = (node._fifo || []).reduce((s, it) => s + (it.amount || 0), 0);
    const processed = node.processed || 0;
    const avgWait = processed > 0 ? Math.round((node.totalWait || 0) / processed * 100) / 100 : 0;
    const rows = [
      ['In service', String(inService)],
      ['Waiting in line', String(waiting)],
      ['Processed', String(processed)],
      ['Avg wait', processed > 0 ? `${avgWait} steps` : 'n/a'],
      ['Max wait', processed > 0 ? `${node.maxWait || 0} steps` : 'n/a'],
      ['Peak line', String(node.maxLen || 0)],
    ];
    if (node.maxLine > 0) rows.push(['Turned away', String(node.balked || 0), 'loss']);
    if (node.patience > 0) rows.push(['Gave up', String(node.reneged || 0), 'loss']);
    // Throughput leads in lime; losses read in red (18c).
    rows[2] = ['Processed', String(processed), 'lead'];
    container.innerHTML = '';
    for (const [label, val, tone] of rows) {
      const row = document.createElement('div');
      row.className = 'queue-stat-row';
      const l = document.createElement('span'); l.className = 'queue-stat-label'; l.textContent = label;
      const v = document.createElement('span'); v.className = 'queue-stat-val'; v.textContent = val;
      if (tone === 'lead') v.style.color = 'var(--accent)';
      else if (tone === 'loss' && val !== '0') v.style.color = 'var(--red)';
      row.appendChild(l); row.appendChild(v);
      container.appendChild(row);
    }
  }

  // Diagram-wide totals per resource type (defined types first, then any
  // untyped colors actually present). Infinite sources are not counted.
  _fillTotals(container) {
    container.innerHTML = '';
    const totals = {};
    for (const n of this.diagram.nodes.values()) {
      if (n.type === NodeType.SOURCE && !n.limited) continue;
      for (const [c, cnt] of Object.entries(n.colorMap || {})) totals[c] = (totals[c] || 0) + cnt;
    }
    const shown = new Set();
    for (const t of this.diagram.resourceTypes) {
      const key = (t.color || '').toLowerCase();
      this._typeRow(container, t.color, t.name || '(unnamed)', totals[t.color] || 0);
      shown.add(key);
    }
    for (const [color, cnt] of Object.entries(totals)) {
      if (shown.has(color.toLowerCase())) continue;
      this._typeRow(container, color, this.diagram.resourceTypeName(color) || this.diagram.resourceOrigin(color), cnt);
    }
    if (!container.childElementCount) container.innerHTML = '<p class="props-info">No resources held yet.</p>';
  }

  // Re-fill whichever per-type readout is currently on screen (called each step).
  _refreshTypeReadouts() {
    this._refreshLive();
    const nodeEl = document.getElementById('node-holdings');
    if (nodeEl && this._selectedType === 'node') {
      const node = this.diagram.nodes.get(this._selectedId);
      if (node) this._fillHoldings(nodeEl, node);
    }
    const qmEl = document.getElementById('queue-metrics');
    if (qmEl && this._selectedType === 'node') {
      const node = this.diagram.nodes.get(this._selectedId);
      if (node && node.type === NodeType.QUEUE) this._fillQueueMetrics(qmEl, node);
    }
    const totEl = document.getElementById('diagram-totals');
    if (totEl) this._fillTotals(totEl);

    // Connection readouts (live flow, activator status, delay batches).
    if (this._selectedType === 'conn') {
      const conn = this.diagram.connections.get(this._selectedId);
      const liveEl = document.getElementById('conn-live');
      if (conn && liveEl) this._fillConnLive(liveEl, conn);
      const drawEl = document.getElementById('draw-stock');
      if (conn && drawEl) this._fillDrawStock(drawEl, conn);
      const actEl = document.getElementById('act-status');
      if (conn && actEl) this._fillActStatus(actEl, conn);
    }
    const dbEl = document.getElementById('delay-batches');
    if (dbEl && this._selectedType === 'node') {
      const node = this.diagram.nodes.get(this._selectedId);
      if (node && node.type === NodeType.DELAY) this._fillDelayBatches(dbEl, node);
    }
  }

  // In-flight batches held by a delay (18d): units, a progress bar filling as
  // the batch matures, and when it is due (room is not guaranteed).
  _fillDelayBatches(container, node) {
    container.innerHTML = '';
    if (this._scrubIndex != null) {
      // History contains totals, not the live queue's individual batches.
      const entry = this.engine.history[this._scrubIndex];
      const total = entry?.snap?.[node.id];
      const info = document.createElement('p');
      info.className = 'props-info';
      info.textContent = total == null ? 'No recorded total for this step.'
        : `Replay · Step ${entry.step} · ${total} in flight${total ? ' · Batch details not recorded.' : ''}`;
      container.appendChild(info);
      return;
    }
    const q = node._queue || [];
    if (!q.length) { container.innerHTML = '<p class="props-info">Nothing in flight.</p>'; return; }
    for (const b of q) {
      const row = document.createElement('div');
      row.className = 'delay-batch';
      const head = document.createElement('div');
      head.className = 'delay-batch-head';
      const units = document.createElement('span');
      units.className = 'delay-batch-units';
      units.textContent = `${b.amount} unit${b.amount !== 1 ? 's' : ''}`;
      const rel = document.createElement('span');
      rel.className = 'delay-batch-release';
      rel.textContent = b.held ? 'waiting for room' : `due step ${this.engine.step + (b.stepsLeft || 0)}`;
      head.appendChild(units); head.appendChild(rel);
      const bar = document.createElement('div');
      bar.className = 'delay-batch-bar';
      const fillEl = document.createElement('div');
      const p = b.held ? 1 : node.delay > 0 ? Math.max(0, Math.min(1, 1 - (b.stepsLeft || 0) / node.delay)) : 1;
      fillEl.style.width = `${Math.round(p * 100)}%`;
      bar.appendChild(fillEl);
      row.appendChild(head); row.appendChild(bar);
      container.appendChild(row);
    }
  }

  // A boundary names its endpoint. Warnings elsewhere in the group are
  // observations, not a claim that this wire was blocked by those nodes.
  _foldPanel(panel, group, endpoint = null) {
    const box = document.createElement('div');
    box.className = 'fold-inspect';
    panel.append(box);
    this._foldPanels.push({ box, group, endpoint });
    this._refreshFoldPanels();
  }

  _refreshFoldPanels() {
    for (const part of this._foldPanels) {
      if (part.refresh) { part.refresh(); continue; }
      const { box, group, endpoint } = part;
      const stops = this.renderer._groupEls.get(group.id)?._foldStops;
      const sig = JSON.stringify([group.label, endpoint?.label, ...(stops || [])]);
      if (part.sig === sig) continue;
      part.sig = sig;
      const focused = box.contains(document.activeElement) && document.activeElement.dataset.inspect;
      box.replaceChildren();
      const caption = text => { box.appendChild(document.createElement('small')).textContent = text; };
      const link = node => {
        const b = document.createElement('button'), action = document.createElement('span');
        b.className = 'btn';
        b.dataset.inspect = node.id;
        const note = stops?.get(node.id);
        action.textContent = 'Inspect ›';
        b.append((node.label || node.type) + (note ? ' · ' + note : ''), action);
        b.onclick = () => this._inspectFold(group, node);
        box.append(b);
      };
      if (endpoint) {
        caption('Endpoint in ' + (group.label || 'folded group'));
        link(endpoint);
      }
      let first = true;
      for (const id of stops?.keys() || []) {
        if (id === endpoint?.id) continue;
        const node = this.diagram.nodes.get(id);
        if (!node) continue;
        if (first) caption(endpoint ? 'Also inside' : 'Inside this group');
        first = false;
        link(node);
      }
      if (focused) (box.querySelector(`[data-inspect="${CSS.escape(focused)}"]`) ||
        box.querySelector('button') || document.getElementById('group-fold'))?.focus({ preventScroll: true });
    }
  }

  // Follow a crossing without opening a group or changing the Fieldwork listener.
  _selectBoundary(id, type, focus) {
    this._navigatingFold = true;
    try { this.editor._select(id, type); }
    finally { this._navigatingFold = false; }
    document.getElementById('props-content').querySelector(focus)?.focus();
  }

  _foldCrossings(panel, group) {
    const box = document.createElement('div'), heading = document.createElement('small');
    box.className = 'fold-inspect fold-crossings';
    box.append(heading);
    const rows = [], seen = new Map();
    const name = id => {
      const node = this.diagram.nodes.get(id);
      return node?.label || node?.type || '?';
    };
    for (const c of this.diagram.connections.values()) {
      if (c.type !== ConnectionType.RESOURCE) continue;
      const from = this.renderer.foldOver(c.sourceId) === group;
      const to = this.renderer.foldOver(c.targetId) === group;
      if (from === to) continue;
      const label = (from ? 'Out · ' : 'In · ') + name(c.sourceId) + ' → ' + name(c.targetId)
        + (c.label ? ' (' + c.label + ')' : '');
      const n = (seen.get(label) || 0) + 1;
      seen.set(label, n);
      const b = document.createElement('button'), reading = document.createElement('span');
      b.className = 'btn';
      b.dataset.crossing = c.id;
      b.append(label + (n > 1 ? ' (' + n + ')' : ''), reading);
      b.onclick = () => this._selectBoundary(c.id, 'conn', '[data-boundary-group="' + CSS.escape(group.id) + '"]');
      rows.push({ id: c.id, reading });
      box.append(b);
    }
    if (!rows.length) return;
    panel.append(box);
    // Never compare an accumulated span with a single step. Use the last
    // recorded interval even when live execution is ahead of the history.
    let shown;
    const refresh = () => {
      const h = this.engine.history, i = this._scrubIndex ?? h.length - 1;
      const now = h[i], prev = h[i - 1], before = h[i - 2];
      if (shown === now && heading.textContent) return;
      shown = now;
      const measured = prev && now?.flows?.conns;
      const single = measured && now.step === prev.step + 1;
      const compare = single && prev.flows?.conns && before && prev.step === before.step + 1;
      heading.textContent = !measured ? 'Boundary wires · no recorded transfers yet'
        : compare ? 'Moved · steps ' + prev.step + ' → ' + now.step
        : single ? 'Moved · step ' + now.step
        : 'Total moved · steps ' + (prev.step + 1) + '–' + now.step;
      for (const { id, reading } of rows) {
        const value = measured?.[id] ?? 0, old = prev?.flows?.conns?.[id] ?? 0;
        reading.textContent = !measured ? '—' : compare && old !== value ? old + ' → ' + value : String(value);
        reading.classList.toggle('changed', !!compare && old !== value);
      }
    };
    this._foldPanels.push({ refresh });
    refresh();
  }

  _inspectFold(group, node) {
    const r = this.renderer;
    if (r.foldOver(node.id) !== group) return;
    const d = this.diagram, id = this._selectedId, type = this._selectedType;
    const visit = { group, node, members: [...group.folded], id, type,
      origin: (type === 'conn' ? d.connections : d.groups).get(id),
      x: r._panX, y: r._panY, scale: r._scale, scroll: document.getElementById('props-content').scrollTop };
    this._navigatingFold = true;
    try {
      this._toggleFold(group.id);
      visit.open = group.folded;
      visit.inside = d.groupMembers(group).map(n => n.id).join();
      this._foldVisit = visit;
      this.editor._select(node.id, 'node');
    } finally { this._navigatingFold = false; }
    if (r._scale < 0.4) r.zoomStep(0.7 / r._scale);
    r.centerOn(node.x, node.y);
    document.getElementById('fold-back')?.focus();
    this._announce(this.editor._describeItem(node, 'node'));
  }

  // A visit lasts while its node, or a wire on that node, is selected and what Back
  // returns to is as it was. Folding or opening the group by hand replaces `folded`,
  // and undo or a load replaces the objects, so either one ends it.
  _foldVisitLive(visit = this._foldVisit, id = this._selectedId, type = this._selectedType) {
    if (!visit) return false;
    const d = this.diagram, { group, node, origin } = visit;
    if (d.groups.get(group.id) !== group || d.nodes.get(node.id) !== node || group.folded !== visit.open) return false;
    if (!origin || (visit.type === 'conn' ? d.connections : d.groups).get(visit.id) !== origin) return false;
    const wire = type === 'conn' && d.connections.get(id);
    if (id !== node.id && !(wire && (wire.sourceId === node.id || wire.targetId === node.id))) return false;
    return d.groupMembers(group).map(n => n.id).join() === visit.inside;
  }

  _foldBack(panel, visit) {
    const { group, node, id, type } = visit;
    const button = document.createElement('button');
    button.id = 'fold-back';
    button.className = 'btn';
    button.textContent = '‹ Back to ' + (type === 'conn' ? 'boundary wire' : group.label || 'group');
    button.onclick = () => {
      const d = this.diagram, r = this.renderer;
      if (this._foldVisit !== visit || !this._foldVisitLive()) {
        this._foldVisit = null;
        this._renderProps();
        return;
      }
      // Restore exactly the old membership, never sweep in new neighbours.
      group.folded = visit.members.filter(key => d.nodes.has(key) && !r.isHidden(key));
      this._foldVisit = null;
      r.render();
      r.zoomStep(visit.scale / r._scale);
      r.setPan(visit.x, visit.y);
      this._navigatingFold = true;
      try {
        const wire = type === 'conn' && d.connections.get(id);
        if (wire && !r._putAway(wire)) this.editor._select(id, type);
        else this.editor._select(group.id, 'group');
      } finally { this._navigatingFold = false; }
      this._keepFolds();
      panel.scrollTop = visit.scroll;
      (panel.querySelector(`[data-inspect="${CSS.escape(node.id)}"]`) ||
        panel.querySelector('#group-fold, [data-inspect]'))?.focus();
    };
    panel.append(button);
    // An edit on the canvas can end the visit without a new selection.
    this._foldPanels.push({ refresh: () => {
      if (this._foldVisit === visit && !this._foldVisitLive()) this._foldVisit = null;
      if (this._foldVisit !== visit) button.remove();
    } });
  }

  _groupProps(panel, group) {
    this._titleTyped(panel, 'Container group', group.label || '(unnamed)', group.color || '#4a9eff', 'groups-notes');
    const inside = this.diagram.groupMembers(group), folded = this.renderer.isFolded(group), row = document.createElement('div');
    row.className = 'prop-row';
    const fold = Object.assign(document.createElement('button'), { id: 'group-fold', className: 'btn', textContent: folded ? 'Open' : 'Fold', disabled: !inside.length });
    fold.style.flex = '1';
    fold.title = !inside.length ? 'Nothing inside to fold' : folded ? 'Show the nodes inside' : 'Show one value in place of the nodes inside';
    fold.onclick = () => { this._toggleFold(group.id); document.getElementById('group-fold')?.focus(); };
    row.appendChild(fold);
    panel.appendChild(row);
    if (folded) this._foldPanel(panel, group);
    if (inside.length) {
      const line = document.createElement('div'), name = document.createElement('label'), pick = document.createElement('select');
      line.className = 'prop-row'; name.textContent = 'Reading'; name.htmlFor = pick.id = 'group-reading';
      pick.title = 'The value shown while folded';
      pick.append(...inside.map(n => new Option(n.label || n.type, n.id)));
      pick.value = this.diagram.groupReading(group).id;
      pick.onchange = () => { group.reading = pick.value; this.renderer.render(); this._keepFolds(); };
      line.append(name, pick);
      panel.appendChild(line);
    }
    if (folded) this._foldCrossings(panel, group);
    this._field(panel, 'Label', 'text', group.label, v => { group.label = v; this.renderer.render(); });
    this._colorField(panel, 'Color', group.color || '#4a9eff', v => { group.color = v; this.renderer.render(); });
    // Folded, the frame keeps its size: a smaller one would leave nodes outside when it opens.
    if (!folded) this._field(panel, 'Width', 'number', group.w, v => { group.w = Math.max(40, parseInt(v) || 100); this.renderer.render(); });
    if (!folded) this._field(panel, 'Height', 'number', group.h, v => { group.h = Math.max(30, parseInt(v) || 80); this.renderer.render(); });
    this._sep(panel);
    const delRow = document.createElement('div');
    delRow.className = 'prop-row';
    delRow.appendChild(document.createElement('label'));
    const delBtn = document.createElement('button');
    delBtn.textContent = 'Delete group'; delBtn.className = 'btn btn-danger'; delBtn.style.flex = '1';
    delBtn.addEventListener('click', () => {
      this.diagram.removeGroup(group.id);
      this.editor._select(null, null);
      this.renderer.render();
      this._commit();
    });
    delRow.appendChild(delBtn);
    panel.appendChild(delRow);
  }

  _noteProps(panel, note) {
    this._titleTyped(panel, 'Annotation', 'Sticky note', note.color || '#f6e05e', 'groups-notes');
    const row = document.createElement('div');
    row.className = 'prop-row'; row.style.alignItems = 'flex-start';
    const lbl = document.createElement('label'); lbl.textContent = 'Text';
    const ta = document.createElement('textarea');
    ta.className = 'note-textarea'; ta.value = note.text || '';
    ta.addEventListener('input', () => { note.text = ta.value; this.renderer.render(); });
    row.appendChild(lbl); row.appendChild(ta);
    panel.appendChild(row);
    this._colorField(panel, 'Color', note.color || '#f6e05e', v => { note.color = v; this.renderer.render(); });
    this._field(panel, 'Width', 'number', note.w, v => { note.w = Math.max(40, parseInt(v) || 100); this.renderer.render(); });
    this._field(panel, 'Height', 'number', note.h, v => { note.h = Math.max(30, parseInt(v) || 60); this.renderer.render(); });
    this._sep(panel);
    const delRow = document.createElement('div');
    delRow.className = 'prop-row';
    delRow.appendChild(document.createElement('label'));
    const delBtn = document.createElement('button');
    delBtn.textContent = 'Delete note'; delBtn.className = 'btn btn-danger'; delBtn.style.flex = '1';
    delBtn.addEventListener('click', () => {
      this.diagram.removeNote(note.id);
      this.editor._select(null, null);
      this.renderer.render();
      this._commit();
    });
    delRow.appendChild(delBtn);
    panel.appendChild(delRow);
  }

  _chartProps(panel, chart) {

    this._titleTyped(panel, 'Canvas widget', chart.label || 'Chart', '#26c6da', 'canvas-charts');
    this._field(panel, 'Title', 'text', chart.label, v => { chart.label = v; this.renderer.render(); });

    // Visualization style picker.
    this._section(panel, 'Style');
    const typeChips = document.createElement('div');
    typeChips.className = 'var-chip-group chart-type-chips';
    for (const [key, icon, label] of [
      ['line', 'chart-line', 'Line'], ['area', 'chart-area', 'Area'], ['bars', 'chart-column', 'Bars'], ['step', 'stairs', 'Step'],
      ['phase', 'circle-notch', 'Phase'],
    ]) {
      const chip = document.createElement('button');
      chip.className = 'var-chip' + ((chart.chartType || 'line') === key ? ' active' : '');
      chip.innerHTML = `<i class="fa-solid fa-${icon}" aria-hidden="true"></i> ${label}`;
      chip.addEventListener('click', () => {
        chart.chartType = key;
        this._renderProps(); this.renderer.render(); this._commit();
      });
      typeChips.appendChild(chip);
    }
    panel.appendChild(typeChips);
    if ((chart.chartType || 'line') === 'phase') {
      const axis = k => () => this.diagram.nodes.get(chart.nodeIds?.[k])?.label || 'pick a node';
      this._readout(panel, [['Across', axis(0)], ['Up', axis(1)]]);
    }

    this._field(panel, 'Width', 'number', chart.w, v => { chart.w = Math.max(120, parseInt(v) || 240); this.renderer.render(); });
    this._field(panel, 'Height', 'number', chart.h, v => { chart.h = Math.max(80, parseInt(v) || 150); this.renderer.render(); });

    this._section(panel, 'Tracked nodes');

    // Existing series, each with its plot color and a remove button.
    chart.nodeIds = (chart.nodeIds || []).filter(id => this.diagram.nodes.has(id));
    if (!chart.nodeIds.length) this._info(panel, 'None yet');
    chart.nodeIds.forEach((id) => {
      const node = this.diagram.nodes.get(id);
      const row = document.createElement('div');
      row.className = 'prop-row inline-row';
      const sw = document.createElement('span');
      sw.style.cssText = `flex:0 0 12px;width:12px;height:12px;border-radius:2px;background:${chartSeriesColor(this.diagram, id)};`;
      const name = document.createElement('span');
      name.style.cssText = 'flex:1;font-size:12px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      name.textContent = node.label || node.type;
      const rm = document.createElement('button');
      rm.appendChild(this._faIcon('xmark'));
      rm.setAttribute('aria-label', 'Stop tracking node');
      rm.className = 'btn';
      rm.style.cssText = 'padding:2px 8px;flex-shrink:0;';
      rm.addEventListener('click', () => {
        chart.nodeIds = chart.nodeIds.filter(x => x !== id);
        this._renderProps(); this.renderer.render(); this._commit();
      });
      row.appendChild(sw); row.appendChild(name); row.appendChild(rm);
      panel.appendChild(row);
    });

    // Add-series dropdown: chartable nodes (anything except infinite sources)
    // not already tracked.
    const available = [...this.diagram.nodes.values()]
      .filter(n => !(n.type === NodeType.SOURCE && !n.limited))
      .filter(n => !chart.nodeIds.includes(n.id));
    const addRow = document.createElement('div');
    addRow.className = 'prop-row';
    const sel = document.createElement('select');
    sel.style.flex = '1';
    const ph = document.createElement('option');
    ph.value = ''; ph.textContent = available.length ? 'Add node…' : 'No nodes available';
    sel.appendChild(ph);
    for (const n of available) {
      const o = document.createElement('option');
      o.value = n.id; o.textContent = n.label || n.type;
      sel.appendChild(o);
    }
    sel.disabled = !available.length;
    sel.addEventListener('change', () => {
      if (!sel.value) return;
      chart.nodeIds.push(sel.value);
      this._renderProps(); this.renderer.render(); this._commit();
    });
    addRow.appendChild(sel);
    panel.appendChild(addRow);

    this._sep(panel);
    const delRow = document.createElement('div');
    delRow.className = 'prop-row';
    delRow.appendChild(document.createElement('label'));
    const delBtn = document.createElement('button');
    delBtn.textContent = 'Delete chart'; delBtn.className = 'btn btn-danger'; delBtn.style.flex = '1';
    delBtn.addEventListener('click', () => {
      this.diagram.removeChart(chart.id);
      this.editor._select(null, null);
      this.renderer.render();
      this._commit();
    });
    delRow.appendChild(delBtn);
    panel.appendChild(delRow);
  }

  // Apply an amount edit from the properties panel: `to` an amount, or one more or less
  // (`by`), which keeps a mixed holding's colours intact where the typed field deliberately
  // retypes the whole amount to a single colour. Mid-run it belongs to the run, which has
  // it in its list. At rest the count is the starting baseline, and the engine seeds a
  // Delay's or Queue's pipeline from it when the run begins.
  _setAmount(node, to, color, by = 0) {
    if (this.engine.step > 0) {
      this.engine.setAmount(node.id, { to, by, color });
      this._showMoves();
      return;
    }
    if (!by) { node.setCount(Math.max(0, to), color); return; }
    if (by > 0) node.addResources(by, color); else node.takeResources(-by);
    // At rest this field IS the starting amount, so the nudge has to move the
    // reset baseline with it. addResources/takeResources only touch the live
    // count (setCount is what writes the baseline), so the +/- buttons changed
    // the number on the canvas, in undo and in autosave, and then Reset or a
    // reload put it straight back.
    node._initialResources = node.resources;
    node._initialColorMap = { ...node.colorMap };
  }

  // Mid-run an amount belongs to the run and its list, so typing one is no step of Undo. What
  // was typed before the first step is the model's, also when the field is left after it.
  _amountInput(input) {
    let start = false;
    input.addEventListener('input', () => { if (this.engine.step === 0) start = true; });
    input.addEventListener('change', e => { if (!start) e.stopPropagation(); start = false; });
  }

  _nodeProps(panel, node) {
    const typeColor = (typeof NODE_STROKE !== 'undefined' && NODE_STROKE[node.type]) || 'var(--accent)';
    this._titleTyped(panel, node.type[0].toUpperCase() + node.type.slice(1), node.label || '(unnamed)', typeColor, `node-${node.type}`);
    if (this._foldVisitLive()) this._foldBack(panel, this._foldVisit);
    // The same silhouette the palette and the canvas use, instead of a plain dot.
    const glyph = document.querySelector(`[data-tool="place-${node.type}"] svg`);
    if (glyph) panel.querySelector('.props-dot')?.replaceWith(glyph.cloneNode(true));

    // Hero readout: the node's headline value, front and centre (4a).
    if (node.type !== NodeType.SOURCE) this._heroCard(panel, node);

    this._section(panel, 'Properties');
    this._field(panel, 'Label', 'text', node.label, v => { node.label = v; this.renderer.render(); });

    // Type-specific fields
    if (node.type === NodeType.SOURCE) {
      this._colorField(panel, 'Resource color', node.resourceColor || '#ffa726', v => {
        node.resourceColor = v; if (!this.engine.running) this.renderer.forgetFlowFrom(node.id); this.renderer.render();
      }, false, true);
      this._checkRow(panel, 'Limited stock', node.limited, v => {
        node.limited = v;
        if (v) {
          const stock = isFinite(node.resources) ? node.resources : 10;
          node.setCount(stock, node.resourceColor || DEFAULT_COLOR);
        } else {
          node.resources = Infinity; node.colorMap = {};
          node._initialResources = Infinity; node._initialColorMap = {};
        }
        this._renderProps(); this.renderer.render();
      });
      if (node.limited) {
        this._field(panel, 'Stock', 'number', isFinite(node.resources) ? node.resources : 0, v => {
          // Mid-run this is the stock left, not a new start for Reset to return to.
          this._setAmount(node, parseInt(v) || 0, node.resourceColor || DEFAULT_COLOR);
          this.renderer.render();
        });
        this._amountInput(panel.lastElementChild.querySelector('input'));
      }
    }

    if (node.type !== NodeType.SOURCE && node.type !== NodeType.REGISTER
      && node.type !== NodeType.DRAIN && node.type !== NodeType.TRADER) {
      // node.resources is the live count once a run has stepped; only at rest
      // does this field set the baseline that Reset returns to. Label it
      // honestly here, and keep it honest per step in _refreshResourceCount.
      // A Delay's or Queue's amount edit moves the in-flight pipeline, so it
      // must not run per keystroke: see the commitOn note on _field.
      const pipelineNode = node.type === NodeType.DELAY || node.type === NodeType.QUEUE;
      this._field(panel, this.engine.step > 0 ? AMOUNT_LABEL_LIVE : AMOUNT_LABEL_AT_REST, 'number', node.resources, v => {
        // Keep the node's own colour. setCount defaults to DEFAULT_COLOR, so
        // retyping a pool's amount used to convert every typed resource it held
        // to untyped grey: the node greyed out on the canvas and Holdings
        // started listing a raw hex instead of the resource type's name.
        this._setAmount(node, Math.max(0, parseInt(v) || 0), node.displayColor || DEFAULT_COLOR);
        this.renderer.render();
        // The hero readout and the per-type holdings sit in this same panel and
        // are not rebuilt by an edit, so without this the panel showed the old
        // number directly above the new one.
        this._refreshResourceCount();
        this._refreshTypeReadouts();
      }, '', pipelineNode ? 'change' : 'input');
      // Quick +/- steppers for adjusting the current amount during play
      // (these nudge the live value without changing the starting baseline).
      const stepRow = panel.lastElementChild;
      stepRow.classList.add('amount-row');
      this._amountInput(stepRow.querySelector('input'));
      const stepBtns = document.createElement('div');
      stepBtns.className = 'stepper';
      for (const [icon, aria, delta] of [['minus', 'Remove one resource', -1], ['plus', 'Add one resource', 1]]) {
        const b = document.createElement('button');
        b.appendChild(this._faIcon(icon));
        b.setAttribute('aria-label', aria);
        b.className = 'btn';
        b.addEventListener('click', () => {
          if (delta > 0 ? node.resources >= node.capacity : node.resources <= 0) return;
          this._setAmount(node, null, node.displayColor || DEFAULT_COLOR, delta);
          this.renderer.render();
          this._refreshResourceCount();
          this._refreshTypeReadouts();
          // At rest the count IS the serialized starting baseline, so the
          // edit must reach undo/autosave; mid-run it is a transient live
          // nudge and deliberately stays out of the history.
          if (this.engine.step === 0) this._commit();
        });
        stepBtns.appendChild(b);
      }
      stepRow.appendChild(stepBtns);
    }

    if (node.type === NodeType.POOL || node.type === NodeType.CONVERTER) {
      this._field(panel, 'Capacity', 'text', node.capacity === Infinity ? '' : node.capacity,
        v => {
          if (v === '' || v === '∞') { node.capacity = Infinity; }
          else { const n = parseInt(v, 10); node.capacity = isFinite(n) && n >= 0 ? n : Infinity; }
          this.renderer.render();
        },
        '∞ = unlimited');
    }

    if (node.type === NodeType.CONVERTER) {
      const hasRecipe = node.inputRecipe && node.inputRecipe.length > 0;

      if (!hasRecipe) {
        // ── Legacy single-input mode ──────────────────────────────────────────
        // Consumes → emits pair card (18b): the conversion in one glance.
        const pair = document.createElement('div');
        pair.className = 'conv-pair';
        const mk = (labelTxt) => {
          const cell = document.createElement('div');
          cell.className = 'conv-pair-cell';
          const lab = document.createElement('div');
          lab.className = 'conv-pair-label';
          lab.textContent = labelTxt;
          return { cell, lab };
        };
        const inCell = mk('consumes');
        const inInp = document.createElement('input');
        inInp.type = 'number'; inInp.min = '1';
        inInp.className = 'conv-pair-num';
        inInp.value = String(node.inputAmount);
        inInp.setAttribute('aria-label', 'Resources consumed per conversion');
        inInp.addEventListener('input', () => {
          node.inputAmount = Math.max(1, parseInt(inInp.value) || 1);
          this.renderer.render();
        });
        inCell.cell.appendChild(inInp); inCell.cell.appendChild(inCell.lab);
        const arrow = document.createElement('div');
        arrow.className = 'conv-pair-arrow';
        arrow.appendChild(this._faIcon('arrow-right'));
        const emits = [...this.diagram.connections.values()]
          .filter(c => c.sourceId === node.id && c.type === ConnectionType.RESOURCE)
          .reduce((s, c) => s + (Number(this.engine.valueOf(c, 'rate')) || 0), 0);
        const outCell = mk('emits');
        const outVal = document.createElement('div');
        outVal.className = 'conv-pair-num conv-pair-ro';
        outVal.textContent = String(emits || 0);
        outVal.title = 'Sum of the output connections\' rates';
        outCell.cell.appendChild(outVal); outCell.cell.appendChild(outCell.lab);
        pair.appendChild(inCell.cell); pair.appendChild(arrow); pair.appendChild(outCell.cell);
        panel.appendChild(pair);

        this._colorField(panel, 'Output color', node.outputColor || '#ffa726', v => {
          node.outputColor = v; if (!this.engine.running) this.renderer.forgetFlowFrom(node.id); this.renderer.render();
        }, false, true);

        // Held-inputs readout: progress toward the next conversion.
        const held = document.createElement('div');
        held.className = 'sim-meta';
        const heldRow = document.createElement('div');
        heldRow.className = 'sim-meta-row';
        const hl = document.createElement('span'); hl.textContent = 'Held inputs';
        const hv = document.createElement('b');
        hv.id = 'props-held-value';
        hv.textContent = `${node.resources || 0} / ${node.inputAmount}`;
        heldRow.appendChild(hl); heldRow.appendChild(hv);
        held.appendChild(heldRow);
        panel.appendChild(held);

        const addRecipeBtn = document.createElement('button');
        addRecipeBtn.className = 'btn';
        addRecipeBtn.style.cssText = 'margin-top:6px;width:100%;font-size:11px;';
        addRecipeBtn.textContent = '+ Add multi-ingredient recipe';
        addRecipeBtn.addEventListener('click', () => {
          node.inputRecipe = [{ color: node.outputColor || '#ffa726', amount: 1 }];
          this._commit(); this._renderProps();
        });
        panel.appendChild(addRecipeBtn);
      } else {
        // ── Recipe mode ───────────────────────────────────────────────────────
        this._section(panel, 'Ingredients (per conversion)');

        const recipeList = document.createElement('div');
        recipeList.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-bottom:4px;';
        for (let i = 0; i < node.inputRecipe.length; i++) {
          const ing = node.inputRecipe[i];
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;align-items:center;gap:6px;';

          const colorPicker = document.createElement('input');
          colorPicker.type = 'color';
          colorPicker.value = ing.color || '#ffa726';
          colorPicker.style.cssText = 'width:36px;height:28px;padding:1px;border-radius:4px;cursor:pointer;border:1px solid var(--border);background:none;flex-shrink:0;';
          colorPicker.addEventListener('input', () => { ing.color = colorPicker.value; this.renderer.render(); });
          colorPicker.addEventListener('change', () => { this._commit(); });

          // Resource type shortcut
          if (this.diagram.resourceTypes && this.diagram.resourceTypes.length) {
            const ts = document.createElement('select');
            ts.style.cssText = 'flex:1;font-size:11px;min-width:0;';
            const blank = document.createElement('option');
            blank.value = ''; blank.textContent = '(type)';
            ts.appendChild(blank);
            const cur = (ing.color || '').toLowerCase();
            for (const t of this.diagram.resourceTypes) {
              const o = document.createElement('option');
              o.value = t.color; o.textContent = t.name || '(unnamed)';
              if (t.color && t.color.toLowerCase() === cur) o.selected = true;
              ts.appendChild(o);
            }
            ts.addEventListener('change', () => {
              if (ts.value) { ing.color = ts.value; colorPicker.value = ts.value; this._commit(); this.renderer.render(); }
            });
            row.appendChild(colorPicker); row.appendChild(ts);
          } else {
            const lbl = document.createElement('label');
            lbl.style.cssText = 'font-size:11px;color:var(--text-dim);flex:1;';
            lbl.textContent = 'Color';
            row.appendChild(colorPicker); row.appendChild(lbl);
          }

          const amtInp = document.createElement('input');
          amtInp.type = 'number'; amtInp.min = '1'; amtInp.value = ing.amount || 1;
          amtInp.style.cssText = 'width:52px;text-align:center;';
          amtInp.addEventListener('change', () => {
            ing.amount = Math.max(1, parseInt(amtInp.value) || 1); this._commit();
          });

          const rmBtn = document.createElement('button');
          rmBtn.className = 'btn btn-danger';
          rmBtn.style.cssText = 'padding:2px 7px;font-size:11px;flex-shrink:0;';
          rmBtn.title = 'Remove ingredient';
          rmBtn.appendChild(this._faIcon('times'));
          rmBtn.addEventListener('click', () => {
            node.inputRecipe.splice(i, 1);
            this._commit(); this._renderProps();
          });

          row.appendChild(amtInp); row.appendChild(rmBtn);
          recipeList.appendChild(row);
        }
        panel.appendChild(recipeList);

        const addIngBtn = document.createElement('button');
        addIngBtn.className = 'btn';
        addIngBtn.style.cssText = 'width:100%;font-size:11px;';
        addIngBtn.textContent = '+ Add ingredient';
        addIngBtn.addEventListener('click', () => {
          node.inputRecipe.push({ color: '#ffa726', amount: 1 });
          this._commit(); this._renderProps();
        });
        panel.appendChild(addIngBtn);

        this._sep(panel);
        this._colorField(panel, 'Default output', node.outputColor || '#ffa726', v => {
          node.outputColor = v; if (!this.engine.running) this.renderer.forgetFlowFrom(node.id); this.renderer.render();
        }, false, true);

        const clearRecipeBtn = document.createElement('button');
        clearRecipeBtn.className = 'btn';
        clearRecipeBtn.style.cssText = 'margin-top:4px;width:100%;font-size:11px;';
        clearRecipeBtn.textContent = 'Switch to single-input mode';
        clearRecipeBtn.addEventListener('click', () => {
          node.inputRecipe = []; this._commit(); this._renderProps();
        });
        panel.appendChild(clearRecipeBtn);
      }
      this._section(panel, 'Outputs', 'node-converter');
      this._chipRow(panel, [['partial', 'Allow partial'], ['complete', 'Complete batch']],
        node.completeBatch ? 'complete' : 'partial', mode => {
          node.completeBatch = mode === 'complete';
          this._renderProps();
        }, 'Converter outputs');
      const status = document.createElement('div');
      const cap = this._field(panel, 'Batches / step', 'number', node.batchLimit || '', v => {
        node.batchLimit = Math.max(0, Math.min(10000, Math.floor(Number(v) || 0)));
        status.hidden = !node.completeBatch && !node.batchLimit;
        this._refreshLive();
      }, 'Unlimited');
      cap.min = 0; cap.max = 10000;
      cap.addEventListener('change', () => { cap.value = node.batchLimit || ''; });
      status.hidden = !node.completeBatch && !node.batchLimit;
      this._readout(status, [['Last firing', () => {
        const result = this.engine.batchAt(node.id, this._scrubIndex);
        if (!result) return '—';
        const b = result.blocked;
        if (result.limit) {
          const used = result.completed + '/' + result.limit;
          if (result.stop === 'limit') return used + ' · Limit reached';
          if (result.stop === 'rate') return used + ' · Zero output';
          if (result.short) {
            const part = result.short;
            const name = part.color && (this.diagram.resourceTypeName(part.color) || this.diagram.resourceOrigin(part.color));
            return used + ' · ' + (name || 'Input') + ' ' + fmtStat(part.has) + '/' + fmtStat(part.need);
          }
          if (!b) return used;
        }
        const made = result.conversions + (result.conversions === 1 ? ' batch' : ' batches');
        if (!b) return made;
        const target = this.diagram.nodes.get(b.target);
        const name = target?.label || target?.type || 'Output';
        const prefix = result.limit ? result.completed + '/' + result.limit + ' · ' : result.conversions ? made + ' · ' : '';
        return prefix + 'Held · ' + name + ' room ' + fmtStat(b.room) + '/' + fmtStat(b.required);
      }]]);
      panel.appendChild(status);
    }

    if (node.type === NodeType.TRADER) {
      // What each partner pays per deal, from the rates on the wires.
      const res = c => c.type === ConnectionType.RESOURCE, ins = this.diagram.incoming(node.id).filter(res), outs = this.diagram.outgoing(node.id).filter(res);
      const pays = (c, id) => [`${this.diagram.nodes.get(id)?.label || '?'} pays`, () => [this._rateText(c), this.diagram.resourceTypeName(c.colorFilter)].filter(Boolean).join(' ')];
      const deals = ins.slice(0, outs.length).flatMap((c, k) => [pays(c, c.sourceId), pays(outs[k], outs[k].targetId)]);
      this._section(panel, 'Deal', 'node-trader');
      this._readout(panel, deals.length ? deals : [['Partners', () => `${ins.length} in, ${outs.length} out`]]);
    }

    if (node.type === NodeType.DELAY) {
      this._field(panel, 'Delay steps', 'number', node.delay, v => { node.delay = Math.max(1, parseInt(v) || 1); });
      this._section(panel, 'In flight');
      const db = document.createElement('div');
      db.className = 'type-readout'; db.id = 'delay-batches';
      panel.appendChild(db);
      this._fillDelayBatches(db, node);
    }

    if (node.type === NodeType.QUEUE) {
      this._field(panel, 'Process time', 'number', node.processTime,
        v => { node.processTime = Math.max(1, parseInt(v) || 1); this._refreshLive(); }, 'steps per unit, per server');
      this._formulaField(panel, node.processFormula || '',
        v => { node.processFormula = v.trim(); this.renderer.render(); this._refreshLive(); },
        { showTip: false, placeholder: 'optional, e.g. randomInt(1, 6)', label: 'Process time formula' });
      this._field(panel, 'Servers', 'number', node.servers || 1,
        v => { node.servers = Math.max(1, parseInt(v) || 1); this.renderer.render(); this._refreshLive(); }, 'units served at once');
      this._readout(panel, [['Max rate', () => node.processFormula ? 'varies' : `${fmtVal((node.servers || 1) / node.processTime)}/step`]]);
      this._field(panel, 'Max line', 'number', node.maxLine || '',
        v => { node.maxLine = Math.max(0, parseInt(v) || 0); this.renderer.render(); }, 'no limit');
      this._field(panel, 'Patience', 'number', node.patience || '',
        v => { node.patience = Math.max(0, parseInt(v) || 0); }, 'no limit');
      this._section(panel, 'Live metrics', 'node-queue');
      const qm = document.createElement('div');
      qm.className = 'type-readout queue-metrics'; qm.id = 'queue-metrics';
      panel.appendChild(qm);
      this._fillQueueMetrics(qm, node);
    }

    if (node.type === NodeType.GATE) {
      if (node.gateMode === 'random') node.gateMode = 'probabilistic';
      this._section(panel, 'Routing', 'node-gate');
      this._chipRow(panel, [
        ['deterministic', 'Split'], ['probabilistic', 'Random'], ['bag', 'Bag'],
        ['priority', 'Priority'], ['least', 'Least'], ['all', 'All'],
      ], node.gateMode, v => { node.gateMode = v; this._renderProps(); this.renderer.render(); }, 'Gate mode');

      // Per-output weight cards (18a): slider + mono value + the computed
      // share each output currently gets.
      const outs = [...this.diagram.connections.values()]
        .filter(c => c.sourceId === node.id && c.type === ConnectionType.RESOURCE);
      if (outs.length) {
        this._section(panel, 'Outputs');
        const getW = c => this._weightOf(c);
        for (const c of outs) {
          const tgtNode = this.diagram.nodes.get(c.targetId);
          const card = document.createElement('div');
          card.className = 'gate-out-card';

          const head = document.createElement('div');
          head.className = 'gate-out-head';
          const name = document.createElement('span');
          name.className = 'gate-out-name';
          name.textContent = `→ ${tgtNode ? (tgtNode.label || tgtNode.type) : '?'}`;
          const pct = document.createElement('span');
          pct.className = 'gate-out-pct';
          this._live(pct, () => this._gateShare(node, c));
          head.appendChild(name); head.appendChild(pct);
          card.appendChild(head);

          if (c.weightFormula) {
            const f = document.createElement('div');
            f.className = 'gate-out-formula';
            f.textContent = `⚖ ${c.weightFormula}`;
            f.title = 'Formula weight. Select the connection to edit it.';
            card.appendChild(f);
          } else {
            const row = document.createElement('div');
            row.className = 'gate-out-row';
            const slider = document.createElement('input');
            slider.type = 'range';
            slider.min = '0'; slider.max = String(Math.max(10, ...outs.map(o => Math.ceil(getW(o)))));   // one scale for all, so lengths compare
            slider.value = String(getW(c));
            slider.setAttribute('aria-label', `Weight for ${tgtNode ? tgtNode.label : 'output'}`);
            const num = document.createElement('input');
            num.type = 'number'; num.min = '0';
            num.className = 'gate-out-num';
            num.value = String(c.weight ?? 1);
            num.setAttribute('aria-label', 'Weight value');
            const apply = (v) => {
              const n = parseFloat(v);
              c.weight = isFinite(n) ? Math.max(0, n) : 0;
              this.renderer.render();
              this._renderProps(); // recompute every card's %
            };
            slider.addEventListener('change', () => apply(slider.value));
            slider.addEventListener('input', () => { num.value = slider.value; });
            num.addEventListener('change', () => apply(num.value));
            row.appendChild(slider); row.appendChild(num);
            card.appendChild(row);
          }
          panel.appendChild(card);
        }
      }
    }

    if (node.type === NodeType.REGISTER) {
      this._formulaField(panel, node.formula,
        v => { node.formula = v; this._refreshRegistersAtRest(); this.renderer.render(); },
        { showTip: false });

    }

    this._section(panel, 'Behavior', node.flowMode === 'pull' ? 'flow-mode' : 'activation');

    if (node.type === NodeType.POOL || node.type === NodeType.DRAIN) {
      this._select2(panel, 'Flow', ['push', 'pull'], node.flowMode, v => {
        node.flowMode = v; this._renderProps(); this.renderer.render();
      });
      if (node.flowMode === 'pull') {
        this._select2(panel, 'Pull policy', ['any', 'all'], node.pullPolicy,
          v => { node.pullPolicy = v; });
      }
    }

    this._select2(panel, 'Activation', Object.values(ActivationMode), node.activation,
      v => { node.activation = v; this._renderProps(); this.renderer.render(); });

    // Asynchronous time mode: per-node firing rhythm (only for automatic nodes).
    if (this.diagram.timeMode === 'async' && node.activation === ActivationMode.AUTOMATIC) {
      this._section(panel, 'Timing', 'time-modes');
      this._field(panel, 'Fire every', 'number', node.fireEvery || 1,
        v => { node.fireEvery = Math.max(1, parseInt(v) || 1); }, 'steps between firings');
      this._field(panel, 'Phase', 'number', node.firePhase || 0,
        v => { node.firePhase = Math.max(0, parseInt(v) || 0); }, 'start offset (steps)');
    }

    // Per-type holdings readout (nodes that carry colored resources).
    if (node.type !== NodeType.REGISTER && node.type !== NodeType.DRAIN
      && node.type !== NodeType.TRADER) {
      this._section(panel, 'Holdings by type', 'resource-types');
      const hc = document.createElement('div');
      hc.className = 'type-readout'; hc.id = 'node-holdings';
      panel.appendChild(hc);
      this._fillHoldings(hc, node);
    }

    // End / goal condition (any node with a numeric value)
    if (node.type !== NodeType.SOURCE) {
      this._section(panel, 'Goal', 'end-conditions');
      this._conditionRow(panel, 'End / goal', node,
        { enabled: 'endEnabled', op: 'endOperator', val: 'endValue', lead: 'stop when value' });

      this._section(panel, 'Milestone', 'milestones');
      const tally = read => () => read(this.engine.markOf(node) || { first: null, held: 0, longest: 0, since: this.engine.step });
      const steps = n => `${n} step${n === 1 ? '' : 's'}`;
      this._conditionRow(panel, 'Milestone', node,
        { enabled: 'markEnabled', op: 'markOperator', val: 'markValue', lead: 'when value' },
        details => {
          this._readout(details, [
            ['First', tally(m => m.first === null ? 'not yet' : m.first ? `step ${m.first}` : 'at the start')],
            ['Held', tally(m => `${m.held} of ${steps(this.engine.step - m.since)}`)],
            ['Longest', tally(m => steps(m.longest))],
          ]);
          details.addEventListener('input', () => this._refreshLive());
        });
    }

    // History sparkline lives in the hero card at the top of the panel.
  }

  _connProps(panel, conn) {
    const src = this.diagram.nodes.get(conn.sourceId);
    const tgt = this.diagram.nodes.get(conn.targetId);
    const isRes = conn.type === ConnectionType.RESOURCE;
    this._titleTyped(panel, `${isRes ? 'Resource' : 'State'} connection`,
      `${src?.label || '?'} → ${tgt?.label || '?'}`, isRes ? '#ffa726' : '#7f879c',
      isRes ? 'conn-resource' : 'conn-state');
    if (this._foldVisitLive()) this._foldBack(panel, this._foldVisit);
    for (const node of [src, tgt]) {
      const group = node && this.renderer.foldOver(node.id);
      if (!group) continue;
      if (isRes) {
        const back = document.createElement('button');
        back.className = 'btn fold-return';
        back.dataset.boundaryGroup = group.id;
        back.textContent = '‹ ' + (group.label || 'Group') + ' · boundary wires';
        back.onclick = () => this._selectBoundary(group.id, 'group', '[data-crossing="' + CSS.escape(conn.id) + '"]');
        panel.append(back);
      }
      this._foldPanel(panel, group, node);
    }

    this._section(panel, 'Appearance', 'connecting');

    // Path style selector
    const styleRow = document.createElement('div');
    styleRow.className = 'prop-row';
    const styleLbl = document.createElement('label');
    styleLbl.textContent = 'Style';
    styleRow.appendChild(styleLbl);
    const styleGroup = document.createElement('div');
    styleGroup.className = 'conn-style-group';
    for (const { key, icon, tip } of [
      { key: 'straight', icon: 'minus', tip: 'Straight line' },
      { key: 'curve',    icon: 'bezier-curve', tip: 'Curved. Drag handle to reshape' },
      { key: 'ortho',   icon: 'turn-up', tip: 'Right-angle turns. Drag any segment; end segments add bends' },
    ]) {
      const btn = document.createElement('button');
      btn.className = 'conn-style-btn' + ((conn.pathStyle || 'curve') === key ? ' active' : '');
      btn.title = tip;
      btn.setAttribute('aria-label', tip);
      btn.appendChild(this._faIcon(icon));
      btn.addEventListener('click', () => {
        conn.pathStyle = key;
        conn.cpDx = 0; conn.cpDy = 0; conn.bendPct = 0.5; conn.waypoints = [];
        this.renderer.render();
        this._renderProps();
        this._commit();
      });
      styleGroup.appendChild(btn);
    }
    styleRow.appendChild(styleGroup);
    panel.appendChild(styleRow);

    this._field(panel, 'Label', 'text', conn.label, v => { conn.label = v; this.renderer.render(); });

    if (isRes) {
      const fromGate = src && src.type === NodeType.GATE;
      const fromConverter = src && src.type === NodeType.CONVERTER;
      const fromDelay = src && src.type === NodeType.DELAY;
      // On a trade route the rate is what the partner at the far end pays.
      const payer = tgt?.type === NodeType.TRADER ? src : src?.type === NodeType.TRADER ? tgt : null;

      const rateField = () => {
        const inp = this._field(panel, 'Rate', 'number', conn.rate, v => {
          const n = parseFloat(v); conn.rate = isFinite(n) ? Math.max(0, n) : 0; this.renderer.render(); this._refreshLive();
        });
        inp.setAttribute('data-tour', 'rate'); // lets the onboarding tour spotlight the Rate field
        return inp;
      };

      if (fromGate) {
        // Gates distribute by weight only; rate/timing/filter don't apply. The
        // weight may be a fixed number or a live formula over diagram variables
        // (so the split can shift with simulation state), mirroring formula rates.
        this._section(panel, 'Routing', 'node-gate');
        const useFormula = !!conn.weightFormula || conn._weightWantFormula;
        const srcRow = document.createElement('div');
        srcRow.className = 'prop-row';
        const sl = document.createElement('label'); sl.textContent = 'Weight';
        const ss = document.createElement('select');
        for (const [v, t] of [['fixed', 'Fixed number'], ['formula', 'Formula']]) {
          const o = document.createElement('option');
          o.value = v; o.textContent = t;
          if ((useFormula ? 'formula' : 'fixed') === v) o.selected = true;
          ss.appendChild(o);
        }
        ss.addEventListener('change', () => {
          if (ss.value === 'fixed') { conn.weightFormula = ''; conn._weightWantFormula = false; }
          else conn._weightWantFormula = true; // remember the choice while the formula is still empty
          this._renderProps(); this.renderer.render();
        });
        srcRow.appendChild(sl); srcRow.appendChild(ss);
        panel.appendChild(srcRow);

        if (useFormula) {
          const fRow = document.createElement('div');
          fRow.className = 'prop-row';
          fRow.appendChild(document.createElement('label'));
          const fi = document.createElement('input');
          fi.type = 'text'; fi.value = conn.weightFormula || '';
          fi.placeholder = 'e.g. difficulty * 10';
          fi.addEventListener('input', () => {
            const valid = !fi.value.trim() || validateFormula(fi.value);
            fi.classList.toggle('invalid', !valid);
            if (valid) { conn.weightFormula = fi.value.trim(); this.renderer.render(); }
          });
          fRow.appendChild(fi);
          panel.appendChild(fRow);
        } else {
          this._field(panel, '', 'number', conn.weight, v => {
            const n = parseFloat(v); conn.weight = isFinite(n) ? Math.max(0, n) : 0; this.renderer.render();
          }, 'output share (0 = off)');
        }
        this._readout(panel, [[{ all: 'Takes', priority: 'Rank', bag: 'Tickets', least: 'Output' }[src.gateMode] || 'Share', () => this._gateShare(src, conn)]]);
      } else if (fromDelay) {
        // Delays release matured resources, split across outputs by rate.
        this._section(panel, 'Rate', 'node-delay');
        rateField();
        this._readout(panel, [['Share', () => {
          const all = this.diagram.outgoing(src.id).filter(c => c.type === ConnectionType.RESOURCE).reduce((s, c) => s + (Number(this.engine.valueOf(c, 'rate')) || 0), 0);
          return all > 0 ? `${Math.round((Number(this.engine.valueOf(conn, 'rate')) || 0) / all * 100)}%` : '0%';
        }]]);
      } else {
        const canUseStock = this.engine.availableStock(conn) != null;
        const canSpill = [NodeType.POOL, NodeType.SOURCE].includes(src?.type)
          && tgt?.type === NodeType.DRAIN && tgt.flowMode !== 'pull';
        this._section(panel, payer ? `${payer.label || payer.type} pays` : 'Rate', payer ? 'node-trader' : 'rate-modes');
        this._chipRow(panel, [
          [RateMode.FIXED, 'Fixed'], [RateMode.DICE, 'Dice'],
          [RateMode.FORMULA, 'Formula'], [RateMode.DISTRIBUTION, 'Dist'],
          ...(canUseStock ? [[RateMode.AVAILABLE, 'Available'], [RateMode.DRAW, 'Draw one']] : []),
          ...(canSpill ? [[RateMode.OVERFLOW, 'Overflow']] : []),
        ], conn.rateMode, v => {
          conn.rateMode = v;
          this.renderer.render();
          this._renderProps(); // re-render to show the matching rate field
        }, 'Rate mode').style.flexWrap = 'wrap';

        if (conn.rateMode === RateMode.DRAW) {
          const box = document.createElement('div');
          box.id = 'draw-stock'; box.className = 'type-readout';
          panel.appendChild(box);
          this._fillDrawStock(box, conn);
        } else if (conn.rateMode === RateMode.AVAILABLE) {
          this._readout(panel, [['Eligible now', () => {
            if (!canUseStock) return 'Needs finite stock';
            if (this._scrubIndex != null) return '—';
            const count = this.engine.availableStock(conn);
            return conn.colorFilter ? fmtStat(count) + ' of ' + fmtStat(src.resources) : fmtStat(count);
          }]]);
        } else if (conn.rateMode === RateMode.FIXED) {
          const input = rateField();
          input.step = 'any';
          const odds = document.createElement('div');
          odds.id = 'request-odds';
          odds.setAttribute('aria-live', 'polite');
          input.setAttribute('aria-describedby', odds.id);
          panel.appendChild(odds);
          this._readout(odds, [['Request', () => {
            const index = this._scrubIndex;
            const rate = index == null ? this.engine.valueOf(conn, 'rate')
              : this.engine.valueAt(conn, 'rate', this.engine.history[index]?.step);
            const pick = SimEngine.fixedRequestOdds(this.diagram, conn, rate);
            odds.hidden = !pick;
            if (!pick) return '';
            const pct = p => p < 0.0001 ? '<0.01%' : p > 0.9999 ? '>99.99%' : +(p * 100).toFixed(2) + '%';
            return pick.low + ' at ' + pct(1 - pick.up) + ' · ' + (pick.low + 1) + ' at ' + pct(pick.up);
          }]]);
        } else if (conn.rateMode === RateMode.DICE) {
          this._field(panel, 'Dice', 'text', conn.dice, v => {
            conn.dice = v; this.renderer.render();
          }, '1d6, 2d4, 3d10…');
        } else if (conn.rateMode === RateMode.FORMULA) {
          this._formulaField(panel, conn.formula, v => {
            conn.formula = v; this.renderer.render();
          });
        } else if (conn.rateMode === RateMode.DISTRIBUTION) {
          const dt = conn.distType || 'normal';
          this._select2(panel, 'Distribution', ['normal', 'uniform', 'exponential', 'poisson'], dt, v => {
            conn.distType = v; this._renderProps();
          });
          const p1Label = dt === 'uniform' ? 'Min' : (dt === 'exponential' ? 'Mean' : (dt === 'poisson' ? 'Lambda' : 'Mean'));
          this._field(panel, p1Label, 'number', conn.distParam1 ?? 5, v => {
            conn.distParam1 = parseFloat(v) || 0;
          }, dt === 'uniform' ? 'lower bound' : 'expected value');
          if (dt === 'normal' || dt === 'uniform') {
            const p2Label = dt === 'uniform' ? 'Max' : 'Std Dev';
            this._field(panel, p2Label, 'number', conn.distParam2 ?? 2, v => {
              conn.distParam2 = parseFloat(v) || 0;
            }, dt === 'uniform' ? 'upper bound' : 'spread');
          }
        }

        if (conn.rateMode === RateMode.OVERFLOW) {
          this._readout(panel, [['Overflow from', () => {
            const plan = this.engine.overflowPlan(src);
            if (plan.issue) return plan.issue;
            return [...new Set(plan.feeds.map(c => this.diagram.nodes.get(c.targetId).label || 'Pool'))].join(', ');
          }]]);
        } else if (fromConverter) {
          // Per-connection mint color: colorFilter on outgoing converter connections
          // overrides the node's outputColor for just this output.
          this._section(panel, 'Output color', 'node-converter');
          this._colorField(panel, 'Color', conn.colorFilter || '', v => {
            conn.colorFilter = v; this.renderer.render();
          }, true, true);
        } else {
          // Only Source / Pool outputs honor timing, color filter, condition.
          this._section(panel, 'Timing', 'conditions');
          // A node that acts on a click or a trigger only never asks these settings (see _connFires).
          // The guide behind the ? says what to do instead.
          const acts = moverOf(this.diagram, conn);
          if (acts?.activation === ActivationMode.INTERACTIVE) this._info(panel, 'Clicks & Player skip timing + condition');
          if (acts?.activation === ActivationMode.PASSIVE) this._info(panel, 'Triggers skip timing and condition');

          const period = this._field(panel, 'Interval', 'number', conn.interval, v => {
            conn.interval = Math.max(1, parseInt(v) || 1);
            this.renderer.render();
            this._refreshLive();
          }, 'fire every N steps');
          if (![ActivationMode.INTERACTIVE, ActivationMode.PASSIVE].includes(acts?.activation)) {
            const label = period.previousElementSibling;
            const follow = this._field(panel, 'Follow', 'text', conn.intervalVar || '', v => {
              conn.intervalVar = v.trim();
              label.textContent = conn.intervalVar ? 'Fallback' : 'Interval';
              this.renderer.render();
              this._refreshLive();
            }, 'Variable (optional)');
            if (conn.intervalVar) label.textContent = 'Fallback';
            const names = document.createElement('datalist');
            names.id = this._uid();
            for (const name of this._availableVars()) names.append(new Option(name, name));
            follow.setAttribute('list', names.id);
            panel.append(names);
            this._readout(panel, [['Due if unchanged', () => {
              if (this._scrubIndex != null) return '—';
              const e = this.engine;
              const reading = conn.intervalVar ? e.wirePeriod(conn) : e.valueAt(conn, 'interval', e.step + 1);
              const every = Math.max(1, Math.round(reading ?? conn.interval) || 1);
              const next = 1 + Math.ceil(e.step / every) * every;
              return (reading == null ? 'Fallback ' : 'Every ') + every + ' · step ' + next;
            }]]);
          }

          this._field(panel, 'Chance %', 'number', conn.chance, v => {
            const n = parseFloat(v);
            conn.chance = Math.min(100, Math.max(0, isFinite(n) ? n : 100));
            this.renderer.render();
          }, '0–100');

          this._section(panel, 'Filter', 'conn-colors');

          this._colorField(panel, 'Color filter', conn.colorFilter || '', v => {
            conn.colorFilter = v;
            this.renderer.render();
            this._refreshTypeReadouts();
          }, true, true);

          this._section(panel, 'Condition', 'conditions');

          this._conditionRow(panel, 'Condition', conn,
            { enabled: 'condEnabled', op: 'condOperator', val: 'condValue', val2: 'condValue2', lead: 'if source' },
            (details, opRow) => {
              // Compare against: source value OR a named diagram variable
              const refRow = document.createElement('div');
              refRow.className = 'prop-row';
              const rl = document.createElement('label'); rl.textContent = 'Compare';
              const rs = document.createElement('select');
              for (const [v, t] of [['source', 'Source value'], ['variable', 'Variable'], ['formula', 'Formula']]) {
                const o = document.createElement('option');
                o.value = v; o.textContent = t;
                if (v === (conn.condRefMode || 'source')) o.selected = true;
                rs.appendChild(o);
              }
              const varRow = document.createElement('div');
              varRow.className = 'prop-row';
              varRow.style.display = (conn.condRefMode || 'source') === 'variable' ? '' : 'none';
              const vl = document.createElement('label'); vl.textContent = 'Variable';
              const vi = document.createElement('input');
              vi.type = 'text'; vi.value = conn.condVariable || '';
              vi.placeholder = 'variable name';
              vi.addEventListener('input', () => { conn.condVariable = vi.value; });
              varRow.appendChild(vl); varRow.appendChild(vi);
              // Formula mode: the connection fires while the formula is nonzero,
              // so the operator row does not apply.
              const formulaBox = document.createElement('div');
              this._formulaField(formulaBox, conn.condFormula || '', v => { conn.condFormula = v; this.renderer.render(); },
                { label: 'Fires while', placeholder: 'e.g. a + b >= 1', showTip: false });
              const show = (mode) => {
                varRow.style.display = mode === 'variable' ? '' : 'none';
                formulaBox.style.display = mode === 'formula' ? '' : 'none';
                opRow.style.display = mode === 'formula' ? 'none' : '';
              };
              show(conn.condRefMode || 'source');
              rs.addEventListener('change', () => {
                conn.condRefMode = rs.value;
                show(rs.value);
                this.renderer.render();
              });
              refRow.appendChild(rl); refRow.appendChild(rs);
              details.appendChild(refRow);
              details.appendChild(varRow);
              details.appendChild(formulaBox);
            });
        }
      }

      // Live flow readout: what actually moved down this wire (16a).
      this._section(panel, 'Live');
      const live = document.createElement('div');
      live.className = 'sim-meta'; live.id = 'conn-live';
      panel.appendChild(live);
      this._fillConnLive(live, conn);

    } else {
      // State connection: one primary role, picked up front so the panel only
      // shows the controls that matter. (Model flags stay independent, so old
      // diagrams with combined roles still run; the panel surfaces the first.)
      const role = conn.modifier ? 'modify'
        : (conn.trigger || conn.reverseTrigger) ? 'trigger'
        : conn.activator ? 'activate' : 'variable';

      this._section(panel, 'Role', { modify: 'modifiers', trigger: conn.reverseTrigger && !conn.trigger ? 'reverse-triggers' : 'triggers', activate: 'activators', variable: 'conn-state' }[role]);
      const roleLbl = document.createElement('div');
      roleLbl.className = 'field-label';
      roleLbl.textContent = 'This connection…';
      panel.appendChild(roleLbl);

      const chips = document.createElement('div');
      chips.className = 'var-chip-group role-chips';
      for (const [key, glyph, label] of [
        ['variable', '', 'Variable'],
        ['trigger',  '✷', 'Trigger'],
        ['activate', '⊢', 'Activator'],
        ['modify',   'Δ', 'Modifier'],
      ]) {
        const chip = document.createElement('button');
        chip.className = 'var-chip' + (role === key ? ' active' : '');
        if (glyph) {
          const g = document.createElement('span');
          g.className = 'role-glyph';
          g.textContent = glyph + ' ';
          chip.appendChild(g);
        }
        chip.appendChild(document.createTextNode(label));
        chip.addEventListener('click', () => {
          if (key === role) return;
          // First time the modifier is enabled, default to the simplest mode:
          // a flat amount every step.
          if (key === 'modify' && !conn.modifier && (conn.modMode || 'rate') === 'rate') conn.modMode = 'step';
          if (key === 'trigger' || key === 'modify') conn.readNet = conn.readReceived = false;
          conn.modifier = key === 'modify';
          conn.activator = key === 'activate';
          if (key === 'trigger') { if (!conn.trigger && !conn.reverseTrigger) conn.trigger = true; }
          else { conn.trigger = false; conn.reverseTrigger = false; }
          this._renderProps(); this.renderer.render();
          this._commit();
        });
        chips.appendChild(chip);
      }
      panel.appendChild(chips);
      this._sep(panel);

      if (src?.type === NodeType.POOL && (role === 'variable' || role === 'activate')) {
        this._chipRow(panel, [['stock', 'Stock'], ['received', 'Received'], ['net', 'Net change']],
          conn.readNet ? 'net' : conn.readReceived ? 'received' : 'stock', key => {
            conn.readNet = key === 'net';
            conn.readReceived = key === 'received';
            this._renderProps(); this.renderer.render();
          }, 'Pool reading');
        if (conn.readNet) this._info(panel, 'Last step · closing minus opening');
        if (conn.readReceived) {
          const options = [['', 'All types'], ...this.diagram.resourceTypes.map(t => [t.color, t.name || t.color])];
          if (conn.colorFilter && !options.some(([c]) => c === conn.colorFilter)) {
            options.push([conn.colorFilter, conn.colorFilter]);
          }
          this._chipRow(panel, options, conn.colorFilter || '', color => {
            conn.colorFilter = color;
            this._renderProps(); this.renderer.render();
          }, 'Received type').style.flexWrap = 'wrap';
          this._colorField(panel, 'Custom color', conn.colorFilter || '', color => {
            conn.colorFilter = color;
            this.renderer.render(); this._refreshTypeReadouts();
          }).addEventListener('change', () => this._renderProps());
          this._info(panel, 'Arrivals last step · read next step');
        }
      }

      if (role === 'variable') {
        // No _renderProps() here: rebuilding the panel per keystroke destroyed
        // this input, so typing "Level" saved "L" and the rest went to the
        // canvas shortcuts.
        const warn = document.createElement('p');
        warn.className = 'prop-inline-warn';
        warn.textContent = 'Give this connection a name so its value can be referenced in formulas.';
        warn.hidden = !!conn.variableName;
        this._field(panel, 'Variable name', 'text', conn.variableName || conn.label, v => {
          conn.variableName = v; conn.label = v; this.renderer.render();
          warn.hidden = !!v;
        }, 'used in formulas');
        panel.appendChild(warn);
        if (src) this._readout(panel, [['Value now', () => {
          if (this._scrubIndex == null || !(conn.readReceived || conn.readNet)) return fmtVal(this.engine.stateReading(conn));
          const value = this._poolSignalAt(conn, this._scrubIndex);
          return value == null ? 'Not recorded' : fmtVal(value);
        }]]);

      } else if (role === 'modify') {
        const mode = conn.modMode || 'rate';
        const modeRow = document.createElement('div');
        modeRow.className = 'prop-row';
        const ml = document.createElement('label'); ml.textContent = 'When';
        const ms = document.createElement('select');
        for (const [v, t] of [
          ['step',  'Every step (flat amount)'],
          ['pulse', 'When source fires (flat amount)'],
          ['delta', 'When source changes (× the change)'],
          ['rate',  'Every step (× source value)'],
        ]) {
          const o = document.createElement('option');
          o.value = v; o.textContent = t;
          if (v === mode) o.selected = true;
          ms.appendChild(o);
        }
        ms.addEventListener('change', () => { conn.modMode = ms.value; this._renderProps(); this.renderer.render(); });
        modeRow.appendChild(ml); modeRow.appendChild(ms);
        panel.appendChild(modeRow);

        // Amount source: a fixed number, or a live formula over diagram
        // variables (params, custom vars, published state values).
        const flat = mode === 'step' || mode === 'pulse';
        const useFormula = !!conn.modFormula || conn._modWantFormula;
        const srcRow = document.createElement('div');
        srcRow.className = 'prop-row';
        const sl = document.createElement('label');
        sl.textContent = flat ? 'Amount' : 'Factor';
        const ss = document.createElement('select');
        for (const [v, t] of [['fixed', 'Fixed number'], ['formula', 'Formula']]) {
          const o = document.createElement('option');
          o.value = v; o.textContent = t;
          if ((useFormula ? 'formula' : 'fixed') === v) o.selected = true;
          ss.appendChild(o);
        }
        ss.addEventListener('change', () => {
          if (ss.value === 'fixed') { conn.modFormula = ''; conn._modWantFormula = false; }
          else conn._modWantFormula = true; // remember the choice while the formula is still empty
          this._renderProps(); this.renderer.render();
        });
        srcRow.appendChild(sl); srcRow.appendChild(ss);
        panel.appendChild(srcRow);

        if (useFormula) {
          const fRow = document.createElement('div');
          fRow.className = 'prop-row';
          fRow.appendChild(document.createElement('label'));
          const fi = document.createElement('input');
          fi.type = 'text'; fi.value = conn.modFormula || '';
          fi.placeholder = 'e.g. round(gold * 0.1)';
          fi.addEventListener('input', () => {
            const valid = !fi.value.trim() || validateFormula(fi.value);
            fi.classList.toggle('invalid', !valid);
            if (valid) { conn.modFormula = fi.value.trim(); this.renderer.render(); }
          });
          fRow.appendChild(fi);
          panel.appendChild(fRow);
        } else {
          this._field(panel, '', 'number', conn.modFactor, v => {
            const n = parseFloat(v); conn.modFactor = isFinite(n) ? n : 0; this.renderer.render();
          }, {
            step:  'e.g. 2 = +2 every step',
            pulse: 'e.g. 1 = +1 per firing',
            delta: 'Δtarget = factor × Δsource',
            rate:  'Δ = factor × source / step',
          }[mode]);
        }

        this._readout(panel, [['Last change', () => { const v = this._flowSeen(conn.id, 'mods').last; return (v > 0 ? '+' : '') + this._fmtFlow(v); }]]);

      } else if (role === 'trigger') {
        const failure = conn.reverseTrigger && !conn.trigger;
        this._chipRow(panel, [['fire', 'On fire'], ['fail', 'On failure']], failure ? 'fail' : 'fire', key => {
          conn.trigger = key === 'fire';
          conn.reverseTrigger = key === 'fail';
          this._renderProps(); this.renderer.render();
        }, 'Trigger event');
        const source = !failure && src?.type === NodeType.SOURCE;
        if (source) {
          this._section(panel, 'All triggers from ' + (src.label || 'Source'), 'triggers');
          this._chipRow(panel, [['each', 'Independent'], ['one', 'Choose one']], src.chooseOne ? 'one' : 'each', key => {
            src.chooseOne = key === 'one';
            this._renderProps(); this.renderer.render();
          }, 'Forward triggers');
        }
        if (source && src.chooseOne) {
          this._field(panel, 'Weight', 'number', conn.weight, v => {
            conn.weight = Math.max(0, Math.min(MAX_WEIGHT, Number(v) || 0));
            this.renderer.render(); this._refreshLive();
          });
          const pick = () => this.engine.choiceAt(src.id, this._scrubIndex);
          this._readout(panel, [
            ['This share', () => this.diagram.commandShare(src, conn)],
            ['Selected', () => {
              const p = pick(), target = this.diagram.nodes.get(p?.target);
              return p ? (target?.label || target?.type || '—') + ' · ' + p.weight + '/' + p.total : '—';
            }],
            ['Result', () => pick()?.status || '—'],
          ]);
        } else {
          this._field(panel, 'Chance %', 'number', conn.triggerChance ?? 100, v => {
            const n = parseFloat(v);
            conn.triggerChance = Math.min(100, Math.max(0, isFinite(n) ? n : 100));
            this.renderer.render();
          }, '0–100');
          this._field(panel, 'Every Nth', 'number', conn.triggerEvery ?? 1, v => {
            conn.triggerEvery = Math.max(1, parseInt(v) || 1);
            this.renderer.render();
          }, 'fire target every Nth source firing');
        }

      } else {
        // Activate
        this._conditionRow(panel, 'Condition', conn,
          { enabled: 'activator', op: 'actOperator', val: 'actValue', val2: 'actValue2', lead: src?.type !== NodeType.POOL ? 'enable target when source'
            : conn.readNet ? 'enable when net' : conn.readReceived ? 'enable when received' : 'enable target when source' },
          details => {
            if (!conn.readNet || src?.type !== NodeType.POOL) return;
            const row = document.createElement('div');
            row.className = 'var-chip-group chip-row';
            for (const [op, name] of [['>', 'Gain'], ['<', 'Loss'], ['!=', 'Changed']]) {
              const b = document.createElement('button');
              b.className = 'var-chip';
              b.textContent = name;
              b.onclick = () => {
                conn.actOperator = op;
                conn.actValue = 0;
                this._renderProps(); this.renderer.render(); this._commit();
              };
              const sync = () => {
                const active = conn.actOperator === op && conn.actValue === 0;
                b.classList.toggle('active', active);
                b.setAttribute('aria-pressed', String(active));
              };
              details.addEventListener('input', sync);
              details.addEventListener('change', sync);
              sync();
              row.append(b);
            }
            details.append(row);
          });

        // Live status: is this activator currently allowing the target (16b)?
        const status = document.createElement('div');
        status.className = 'act-status'; status.id = 'act-status';
        panel.appendChild(status);
        this._fillActStatus(status, conn);
      }
    }
  }

  // What a wire moved ('conns') or changed ('mods'), up to the step on screen.
  _flowSeen(id, kind = 'conns') {
    const hist = this.engine.history || [], end = this._scrubIndex ?? hist.length - 1;
    let last = 0, total = 0;
    for (let i = 0; i <= end && i < hist.length; i++) total += last = Number(hist[i].flows?.[kind]?.[id]) || 0;
    return { last, total };
  }

  // A weight formula may roll dice, and looking at the panel must not move a run.
  _weightOf(c) {
    const rng = SimRandom.getState();
    let w;
    try { w = c.weightFormula ? evalFormula(c.weightFormula, this.diagram.variables) : Number(this.engine.valueOf(c, 'weight')); } finally { SimRandom.setState(rng); }
    return isFinite(w) && w >= 0 ? w : c.weightFormula ? 0 : 1;
  }

  // What one gate output is set to get, in the terms of the gate's mode. A split
  // puts what it really got this run in front, as the canvas does: 20/50%.
  _gateShare(gate, c) {
    const outs = this.diagram.outgoing(gate.id).filter(o => o.type === ConnectionType.RESOURCE), all = outs.map(o => this._weightOf(o));
    const k = outs.indexOf(c), w = all[k];
    if (!(w > 0)) return 'off';
    // All mode is not a split: every output takes its full weight in units each step.
    if (gate.gateMode === 'all') return `${Math.round(w)}/step`;
    if (gate.gateMode === 'priority') return `#${all.filter((v, i) => v > w || (v === w && i < k)).length + 1}`;
    if (gate.gateMode === 'least') return 'on';
    if (gate.gateMode === 'bag') { const deal = bagTickets(all); return `${deal[k]} of ${deal.reduce((a, b) => a + b, 0)}`; }
    const sent = outs.map(o => this._flowSeen(o.id).total), sum = sent.reduce((a, b) => a + b, 0);
    return `${sum > 0 ? `${Math.round(sent[k] / sum * 100)}/` : ''}${Math.round(w / all.reduce((a, b) => a + b, 0) * 100)}%`;
  }

  _rateText(c) {
    return { [RateMode.DRAW]: 'Draw one', [RateMode.OVERFLOW]: 'Overflow', [RateMode.AVAILABLE]: 'Available', [RateMode.DICE]: c.dice, [RateMode.FORMULA]: c.formula, [RateMode.DISTRIBUTION]: c.distType }[c.rateMode] ?? String(this.engine.valueOf(c, 'rate'));
  }

  // The fields above edit the model. This is what the run on screen uses instead.
  _heldReadout(panel, conn) {
    const held = Object.entries({ rate: 'Rate', chance: 'Chance', interval: 'Interval', weight: 'Weight' }).filter(([key]) => this.engine.moves.some(m => m.id === conn.id && m.key === key) && knobsOf(this.diagram, conn.id).some(k => k.key === key));
    if (!held.length) return;
    this._section(panel, 'This run', 'try-change');
    this._readout(panel, held.map(([key, label]) => [label, () => fmtStat(Number(this.engine.valueOf(conn, key)))]));
    // Right under the name: the fields that edit the model come after it.
    const first = panel.querySelector('.props-sec');
    if (first !== panel.children[panel.children.length - 2]) first.before(...[...panel.children].slice(-2));
  }

  _fillDrawStock(box, conn) {
    const name = color => this.diagram.resourceTypeName(color) || color;
    const draw = this.engine.drawAt(conn.id, this._scrubIndex);
    const expanded = box.querySelector('details')?.open;
    box.replaceChildren();
    if (draw) this._typeRow(box, draw.color, 'Drew ' + name(draw.color), draw.count + '/' + draw.total);
    if (this._scrubIndex != null) {
      if (!draw) box.textContent = 'No draw at this step';
      return;
    }
    const stock = this.engine.drawStock(conn);
    const total = stock.reduce((sum, item) => sum + item.count, 0);
    const label = document.createElement('div');
    label.className = 'props-info';
    label.textContent = this.engine.availableStock(conn) == null ? 'Needs finite stock' : 'Eligible now · ' + fmtStat(total);
    box.append(label);
    const add = (parent, item) => this._typeRow(parent, item.color, name(item.color), item.count + '/' + total);
    for (const item of stock.slice(0, 3)) add(box, item);
    if (stock.length > 3) {
      const more = document.createElement('details'), summary = document.createElement('summary');
      summary.textContent = (stock.length - 3) + ' more types';
      more.append(summary);
      const fill = () => {
        if (more.open && more.childElementCount === 1) for (const item of stock.slice(3)) add(more, item);
      };
      more.addEventListener('toggle', fill);
      more.open = !!expanded;
      fill();
      box.append(more);
    }
  }

  // "Moved last step / total this run" rows for a resource connection, from
  // the flow records the engine attaches to history entries.
  _fillConnLive(container, conn) {
    const { last, total } = this._flowSeen(conn.id);
    const spillRows = [];
    const history = this.engine.history, index = this._scrubIndex ?? history.length - 1;
    const span = index > 0 ? history[index].step - history[index - 1].step : 1;
    const src = this.diagram.nodes.get(conn.sourceId);
    if (src && this.diagram.nodes.get(conn.targetId)?.type === NodeType.POOL) {
      const plan = this.engine.overflowPlan(src);
      if (plan.wire && plan.feeds.includes(conn)) {
        const drain = this.diagram.nodes.get(plan.wire.targetId);
        spillRows.push(['Spilled to ' + (drain.label || 'Drain') + (span > 1 ? ' · ' + span + ' steps' : ''), this._fmtFlow(this._flowSeen(conn.id, 'spills').last), false]);
      }
    }
    container.innerHTML = '';
    for (const [label, val, lime] of [
      [(conn.rateMode === RateMode.OVERFLOW ? 'Spilled' : 'Moved') +
        (span > 1 ? ' · ' + span + ' steps' : ' last step'), this._fmtFlow(last), true],
      ...spillRows,
      ['Total this run', this._fmtFlow(total), false],
    ]) {
      const row = document.createElement('div');
      row.className = 'sim-meta-row';
      const l = document.createElement('span'); l.textContent = label;
      const b = document.createElement('b'); b.textContent = val;
      if (lime) b.style.color = 'var(--accent)';
      row.appendChild(l); row.appendChild(b);
      container.appendChild(row);
    }
  }

  // A merged history total is not the signal seen by a scheduled action.
  _poolSignalAt(conn, i) {
    const h = this.engine.history, now = h[i];
    if (now?.step === 0) return 0;
    if (!now || h[i - 1]?.step !== now.step - 1) return null;
    if (conn.readNet) {
      const start = h[i - 1].snap[conn.sourceId], end = now.snap[conn.sourceId];
      return Number.isFinite(start) && Number.isFinite(end) ? end - start : null;
    }
    if (!now.flows?.pools) return null;
    return this.engine.received(conn, now.flows.pools[conn.sourceId]?.received || {});
  }

  // One activator's permission, not a claim that the target fired.
  _fillActStatus(container, conn) {
    const src = this.diagram.nodes.get(conn.sourceId);
    if (!conn.activator || !src || !this.diagram.nodes.has(conn.targetId)) {
      container.textContent = '';
      return;
    }
    const e = this.engine, i = this._scrubIndex;
    let value, prior, label;
    const signal = (conn.readReceived || conn.readNet) && src.type === NodeType.POOL;
    if (signal) {
      value = i == null ? e.stateReading(conn) : this._poolSignalAt(conn, i);
      label = i == null ? 'Step ' + e.step : 'Replay ' + e.history[i]?.step;
    } else if (i == null) {
      value = e._stateValueOf(src);
      prior = e.stepStart?.get(src.id);
      label = 'Step ' + e.step;
    } else {
      const now = e.history[i], prev = e.history[i - 1];
      label = 'Replay ' + (now?.step ?? '—');
      // Source history holds stock (or nothing), not cumulative production.
      // Never substitute today's live reading or bridge a sampling gap.
      if (src.type !== NodeType.SOURCE) {
        value = now?.snap?.[src.id];
        if (prev && now?.step === prev.step + 1) prior = prev.snap?.[src.id];
      }
    }
    const name = signal ? e.poolSignalLabel(conn) : src.label || src.type;
    const missing = !Number.isFinite(value);
    container.classList.toggle('unrecorded', missing);
    if (missing) {
      container.classList.remove('blocking');
      container.textContent = label + ' · ' + name + ' not recorded for this condition';
      return;
    }
    const passes = n => e._evalCond(n, conn.actOperator, conn.actValue, conn.actValue2);
    const ok = passes(value), pair = Number.isFinite(prior);
    const state = ok ? 'Allowing' : 'Blocking';
    const status = !pair ? state : passes(prior) === ok ? 'Still ' + state.toLowerCase()
      : ok ? 'Blocking → Allowing' : 'Allowing → Blocking';
    const reading = pair && prior !== value ? prior + ' → ' + value : String(value);
    container.classList.toggle('blocking', !ok);
    container.textContent = label + ' · ' + name + ' ' + reading + ' · ' + status;
  }
}

App._mixin(AppProps);
