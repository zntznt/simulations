// Library, components, and starter templates.
//
// These methods were split out of app.js to keep the App class manageable.
// They are mixed onto App.prototype below, so every call site is unchanged
// (this._x(), window.app._x()). Load order in index.html: after app.js, which
// defines class App; the DOMContentLoaded handler that does `new App()` runs
// only after every sync <script> has executed, so the prototype is complete
// by construction time.

class AppLibrary {
  // ── Library (multiple named diagrams) ──────────────────────────────────────

  _initLibrary() {
    // Starter templates live in the Library now (no separate dropdown). Each
    // entry builds a sample diagram via its existing loader.
    this._templates = [
      // tier: 'start' templates teach one idea in a handful of nodes; 'full'
      // ones are whole economies. `shows` names the building blocks on display.
      { tier: 'start', name: 'Predator & Prey', desc: 'Two populations settle into a steady cycle, with no target set.', shows: 'Registers, modifiers, phase chart', load: () => this._demoEcosystem() },
      { tier: 'start', name: 'When does the shelf run dry?', desc: 'A shop sells two units per step. Compare low-sales runs in Monte Carlo to see when restocking falls short.', shows: 'Parameters, player decisions, run replay', load: () => this._demoRestock() },
      { tier: 'start', name: 'Epidemic (SIR)', desc: 'Infections peak as Rₑ falls through 1, then fade.', shows: 'Formula rates, end condition', load: () => this._demoEpidemic() },
      { tier: 'start', name: 'Supply Chain', desc: 'A 2:1 smelter and a shipping delay: a slow start, then steady output.', shows: 'Converter, delay', load: () => this._demoSupplyChain() },
      { tier: 'start', name: 'Barter Economy', desc: 'Two towns swap grain for timber through a trader. Watch the colors mix.', shows: 'Trader, color filters', load: () => this._demoTradeNetwork() },
      { tier: 'start', name: 'Service Desk', desc: 'Random arrivals at a single server. The line builds and clears.', shows: 'Queue, random arrivals', load: () => this._demoQueue() },
      { tier: 'full', name: 'F2P Mobile Economy', desc: 'Energy, levels, a gacha and a player base in one live-ops loop.', shows: 'Probabilistic gate, activators, AI player', load: () => this._demoF2P() },
      { tier: 'full', name: 'Civilization Empire', desc: 'A 4X empire: population, five yields, buildings and a tech tree.', shows: 'Logistic growth, converters, unlocks', load: () => this._demoCiv() },
      { tier: 'full', name: 'Megafactory Line', desc: 'A four-tier factory where one slow station backs up the whole line.', shows: 'Converters, buffers, a bottleneck', load: () => this._demoFactory() },
      { tier: 'full', name: 'Business Cycle', desc: 'Households, firms, banks and a central bank drive a boom and bust.', shows: 'Circular flow, policy lag', load: () => this._demoBusinessCycle() },
      { tier: 'full', name: 'Food Web', desc: 'Four levels of predators and prey, with nutrients recycled to the plants.', shows: 'Interlocking cycles, collapse', load: () => this._demoFoodWeb() },
      { tier: 'full', name: 'Auction Economy', desc: 'An MMO auction house where prices and stocks swing as supply meets demand.', shows: 'Price formulas, crafting chain', load: () => this._demoAuction() },
      { tier: 'prob', name: 'Dice Pool', desc: 'Roll 5d6 and count the 1s and 2s. A batch draws the whole distribution.', shows: 'Registers, binomial, batch histogram', load: () => this._demoDicePool() },
      { tier: 'prob', name: 'Pity Timer', desc: 'A 2% drop guaranteed by pull 50. How long do players wait?', shows: 'End condition, batch mean and tail', load: () => this._demoPity() },
      { tier: 'prob', name: 'Markov Chain', desc: 'A player drifts between three states until one traps them.', shows: 'Transition matrix, time to absorption', load: () => this._demoMarkov() },
      { tier: 'prob', name: 'Hawk and Dove', desc: 'Fighters and sharers settle into a stable mix set by the prize and the cost.', shows: 'Replicator dynamics, equilibrium', load: () => this._demoHawkDove() },
      { tier: 'prob', name: 'Matchup Meta', desc: 'Four factions and a win chance table. Which ones survive the meta?', shows: 'Payoff matrix, evolving shares', load: () => this._demoMeta() },
    ];

    document.getElementById('btn-library').addEventListener('click', () => this._openLibrary());
    document.getElementById('lib-close').addEventListener('click', () => this._hideModal('lib-overlay'));
    document.getElementById('lib-overlay').addEventListener('click', e => {
      if (e.target.id === 'lib-overlay') this._hideModal('lib-overlay');
    });
    this._modalize('lib-overlay');
    document.getElementById('lib-save').addEventListener('click', () => {
      const name = document.getElementById('lib-name').value.trim()
        || (this.diagram.meta.name || '').trim() || 'Untitled';
      // Capture a small canvas snapshot so the row is recognisable at a glance
      // (15b). Falls back to a blank thumb when rasterizing is unavailable.
      this._captureThumbnail((thumb) => {
        // Fresh read, so a save here does not drop what another tab added.
        const lib = this._getLibrary();
        const entry = { id: this._entryKey(), name, date: new Date().toLocaleString(), data: this.diagram.toJSON(), nodes: this.diagram.nodes.size };
        if (thumb) entry.thumb = thumb;
        lib.push(entry);
        if (!this._saveLibrary(lib)) {
          // Thumbnails are the bulkiest part of an entry; retry without one
          // before declaring storage full.
          delete entry.thumb;
          if (!this._saveLibrary(lib)) {
            this._toast(`Could not save "${name}". Browser storage is full or blocked.`);
            return;
          }
        }
        document.getElementById('lib-name').value = '';
        this._renderLibraryList();
        this._toast(`Saved "${name}" to your Library`);
      });
    });
    document.getElementById('comp-save').addEventListener('click', () => this._saveComponent());
    // Enter in either name field commits its save, so the right-click
    // "Save as component…" flow is type-name-then-Enter.
    document.getElementById('comp-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) this._saveComponent(); }
    });
    document.getElementById('lib-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) document.getElementById('lib-save').click(); }
    });
    for (const id of ['comp-save', 'lib-save']) document.getElementById(id).addEventListener('keydown', e => this._onePress(e));

    // Tabs: one focused list per view. Counts update on every open/save.
    // ARIA tab pattern: one tab stop for the row (roving tabindex), arrow keys
    // and Home/End move between tabs and select them.
    const keys = ['mine', 'components', 'templates'];
    for (const key of keys) {
      document.getElementById(`lib-tab-${key}`)
        .addEventListener('click', () => this._setLibraryTab(key));
    }
    document.querySelector('.lib-tabs').addEventListener('keydown', (e) => {
      const at = keys.indexOf(this._libTab);
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: keys.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const key = keys[(to + keys.length) % keys.length];
      this._setLibraryTab(key);
      document.getElementById(`lib-tab-${key}`).focus();
    });
  }

  _setLibraryTab(key) {
    this._libTab = key;
    for (const k of ['mine', 'components', 'templates']) {
      const active = k === key;
      const tab = document.getElementById(`lib-tab-${k}`);
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(`lib-pane-${k}`).classList.toggle('hidden', !active);
    }
  }

  _updateLibraryCounts() {
    const set = (k, n) => { document.getElementById(`lib-count-${k}`).textContent = n ? String(n) : ''; };
    set('mine', this._getLibrary().length);
    set('components', this._getComponents().length);
    set('templates', this._templates.length);
  }

  // An entry's diagram. Entries store it as an object; older ones hold it as a
  // JSON string inside the JSON, which made every entry about 19% bigger.
  _libraryData(entry) {
    return entry.data && typeof entry.data === 'object' ? entry.data : JSON.parse(entry.json);
  }

  _getLibrary() {
    try { return JSON.parse(localStorage.getItem('sim_library') || '[]'); } catch { return []; }
  }

  // A stable per-entry key so an edit can find its target in a list another tab
  // may have changed since this one was rendered.
  _entryKey() {
    return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // Apply an edit against what storage holds RIGHT NOW, not the array this list
  // was rendered from. Delete, Duplicate and Rename each wrote back the snapshot
  // taken when the list was drawn, so a diagram another tab had saved since was
  // erased along with the edit. Entries are located by id, falling back to a
  // content match for rows saved before ids existed.
  _mutateStore(get, save, entry, index, fn, label) {
    const fresh = get.call(this);
    let i = -1;
    if (entry && entry.id) i = fresh.findIndex(e => e && e.id === entry.id);
    if (i < 0 && entry) {
      i = fresh.findIndex(e => e && e.name === entry.name && e.date === entry.date && e.json === entry.json);
    }
    if (i < 0 && index != null && index >= 0 && index < fresh.length) i = index;
    if (i < 0) {
      this._toast('That entry is no longer there. It may have been changed in another tab.');
      return false;
    }
    fn(fresh, i);
    if (!save.call(this, fresh)) {
      this._toast(`Could not update ${label}. Browser storage is full or blocked.`);
      return false;
    }
    return true;
  }

  // Returns false when the write fails (storage full or blocked) so callers
  // can tell the user instead of toasting a false "Saved".
  _saveLibrary(lib) {
    try { localStorage.setItem('sim_library', JSON.stringify(lib)); return true; } catch { return false; }
  }

  // ── Components (reusable subgraphs) ──────────────────────────────────────────

  _getComponents() {
    try { return JSON.parse(localStorage.getItem('sim_components') || '[]'); } catch { return []; }
  }

  // Same contract as _saveLibrary: false = the write did not stick.
  _saveComponents(list) {
    try { localStorage.setItem('sim_components', JSON.stringify(list)); return true; } catch { return false; }
  }

  _saveComponent() {
    const ids = new Set(this.editor.selection);
    if (!ids.size) { this._toast('Select nodes first, then click Save component.'); return; }
    const name = document.getElementById('comp-name').value.trim() || 'Untitled';
    const nodes = [...ids].map(id => this.diagram.nodes.get(id)).filter(Boolean).map(n => n.toJSON());
    const conns = [...this.diagram.connections.values()]
      .filter(c => ids.has(c.sourceId) && ids.has(c.targetId)).map(c => c.toJSON());
    // Fresh read, so a save here does not drop what another tab added.
    const list = this._getComponents();
    const params = componentParams(nodes, conns, this.diagram.params || {});
    list.push({ id: this._entryKey(), name, date: new Date().toLocaleString(), nodes, conns, params, blockSharing: this.diagram.linksBlocked || undefined });
    if (!this._saveComponents(list)) {
      this._toast(`Could not save "${name}". Browser storage is full or blocked.`);
      return;
    }
    document.getElementById('comp-name').value = '';
    this._renderComponentsList();
    this._toast(`Saved "${name}" as a component`);
  }

  _insertComponent(comp, values = {}) {
    const newIds = this.diagram.insertComponent(comp, values, this._componentOffset(comp));
    this.engine.joinRun(newIds);
    this.renderer.render();
    this.editor._setSelection(newIds, newIds.length === 1 ? newIds[0] : null, 'node');
    this._commit();
    this._hideModal('lib-overlay');
    this._toast(`Inserted "${comp.name}"`);
  }

  // Where an inserted copy goes: centred in the visible canvas, then nudged
  // right until it clears the nodes already there. A fixed 40px offset from
  // where the component was saved dropped it on top of the originals.
  _componentOffset(comp) {
    const xs = comp.nodes.map(n => n.x), ys = comp.nodes.map(n => n.y);
    if (!xs.length) return { x: 40, y: 40 };
    const r = this.renderer.svg.getBoundingClientRect();
    const c = this.renderer.svgPoint(r.left + r.width / 2, r.top + r.height / 2);
    let dx = Math.round(c.x - (Math.min(...xs) + Math.max(...xs)) / 2);
    const dy = Math.round(c.y - (Math.min(...ys) + Math.max(...ys)) / 2);
    const existing = [...this.diagram.nodes.values()];
    const hits = () => comp.nodes.some(n => existing.some(e => Math.abs(e.x - n.x - dx) < 90 && Math.abs(e.y - n.y - dy) < 90));
    // ponytail: linear nudge, capped; a crowded canvas can still overlap after 40 tries.
    for (let i = 0; i < 40 && hits(); i++) dx += 60;
    return { x: dx, y: dy };
  }

  _renderComponentsList() {
    const list = this._getComponents();
    const el = document.getElementById('lib-components');
    this._updateLibraryCounts();
    el.innerHTML = '';
    if (!list.length) {
      el.innerHTML = '<p class="mc-empty">No components yet. Select nodes on the canvas, then click Save component.</p>';
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const comp = list[i];
      const row = document.createElement('div');
      row.className = 'lib-row';
      const info = document.createElement('div');
      info.className = 'lib-info';
      const nn = comp.nodes.length, cn = comp.conns.length;
      info.innerHTML = `<b>${this._esc(comp.name)}</b> <span class="lib-date">${this._esc(comp.date)}</span>`
        + `<span class="lib-desc">${nn} node${nn !== 1 ? 's' : ''}, ${cn} connection${cn !== 1 ? 's' : ''}</span>`;
      const btns = document.createElement('div');
      btns.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
      const insertBtn = document.createElement('button');
      insertBtn.textContent = 'Insert';
      insertBtn.setAttribute('aria-label', `Insert ${comp.name}`);
      insertBtn.className = 'btn btn-primary';
      // One number field per param the component's formulas use; each insert
      // gets its own copy of the param with the value typed here.
      const inputs = {};
      const pnames = Object.keys(comp.params || {});
      if (pnames.length) {
        const pr = document.createElement('div');
        pr.className = 'lib-params';
        for (const p of pnames) {
          const lab = document.createElement('label');
          lab.textContent = p + ' ';
          const inp = document.createElement('input');
          inp.type = 'number'; inp.step = 'any'; inp.value = comp.params[p];
          inp.setAttribute('aria-label', `${comp.name}: ${p}`);
          lab.appendChild(inp);
          pr.appendChild(lab);
          inputs[p] = inp;
        }
        info.appendChild(pr);
      }
      insertBtn.addEventListener('click', () => {
        const values = {};
        for (const [p, inp] of Object.entries(inputs)) if (inp.value !== '') values[p] = Number(inp.value);
        this._insertComponent(comp, values);
      });
      const delBtn = document.createElement('button');
      delBtn.appendChild(this._faIcon('xmark'));
      delBtn.setAttribute('aria-label', 'Delete component');
      delBtn.className = 'btn';
      delBtn.addEventListener('click', () => {
        this._mutateStore(this._getComponents, this._saveComponents, comp, i,
          (l, at) => l.splice(at, 1), 'components');
        this._renderComponentsList();
      });
      btns.appendChild(insertBtn);
      btns.appendChild(delBtn);
      row.appendChild(info);
      row.appendChild(btns);
      el.appendChild(row);
    }
  }

  _openLibrary() {
    this._renderTemplates();
    this._renderComponentsList();
    this._renderLibraryList();
    this._updateLibraryCounts();
    // First run (nothing saved yet) opens on Templates; otherwise keep the
    // last-used tab, defaulting to the user's own diagrams.
    this._setLibraryTab(this._libTab || (this._getLibrary().length ? 'mine' : 'templates'));
    this._showModal('lib-overlay');
  }

  _renderTemplates() {
    const el = document.getElementById('lib-templates');
    el.innerHTML = '';
    const tiers = [['start', 'Start here: one idea each'], ['full', 'Full economies'], ['prob', 'Probability and game theory']];
    for (const [tier, title] of tiers) {
    const head = document.createElement('div');
    head.className = 'lib-subhead';
    head.textContent = title;
    el.appendChild(head);
    for (const t of this._templates.filter(x => x.tier === tier)) {
      const row = document.createElement('div');
      row.className = 'lib-row';
      const info = document.createElement('div');
      info.className = 'lib-info';
      info.innerHTML = `<b>${this._esc(t.name)}</b><span class="lib-desc">${this._esc(t.desc)}</span>`
        + `<span class="lib-shows">${this._esc(t.shows)}</span>`;
      const loadBtn = document.createElement('button');
      loadBtn.textContent = 'Load';
      loadBtn.setAttribute('aria-label', `Load ${t.name}`);
      loadBtn.className = 'btn';
      loadBtn.addEventListener('click', () => this._loadTemplate(t));
      row.appendChild(info);
      row.appendChild(loadBtn);
      el.appendChild(row);
    }
    }
  }

  // Swap the current diagram for a starter template. Shared with _loadDemo so
  // the two cannot drift; each caller adds its own last step.
  _installTemplate(t) {
    const prev = this._snapshot();
    this._clearAll();
    t.load();
    this.diagram.meta.name = t.name;
    this.diagram.meta.description = t.desc;
    this._applyMeta();
    // Reset AFTER the template has built its nodes, not before. _clearAll resets
    // too, but that runs against an empty diagram, so the step-0 baseline it
    // records holds nothing. Leaving it that way meant the first point of every
    // chart was a hole: run a freshly loaded template and the series began at
    // step 1, so the starting amounts never plotted and spike attribution had no
    // "from" value for the first step.
    this.engine.reset();
    this._commitReplace(prev);
    this.renderer.fitView();
    // Repaint the panel. The Simulation rail panel reads the diagram's metadata
    // when it is drawn, so after a template load it went on showing the empty
    // canvas it had been drawn against: a blank Name and a FILE block reading
    // 0 nodes, 0 connections, next to a canvas full of them.
    this._renderProps();
  }

  async _loadTemplate(t) {
    if (!await this._confirmGuard(`Load "${t.name}"? Your current diagram will be replaced (Ctrl+Z to undo).`, 'Load template')) return;
    this._installTemplate(t);
    this._hideModal('lib-overlay');
  }

  _renderLibraryList() {
    const lib = this._getLibrary();
    this._comparisonView?.refreshEntries(lib);
    const el = document.getElementById('lib-list');
    this._updateLibraryCounts();
    el.innerHTML = '';
    if (!lib.length) {
      el.innerHTML = '<p class="mc-empty">No saved diagrams yet. Save the current diagram with a name above.</p>';
      return;
    }
    for (let i = 0; i < lib.length; i++) {
      const entry = lib[i];
      const row = document.createElement('div');
      row.className = 'lib-row';

      // Thumbnail (44×30) makes each saved diagram recognisable (15b).
      const thumb = document.createElement('div');
      thumb.className = 'lib-thumb';
      if (entry.thumb) {
        const img = document.createElement('img');
        img.src = entry.thumb; img.alt = '';
        thumb.appendChild(img);
      }
      row.appendChild(thumb);

      const info = document.createElement('div');
      info.className = 'lib-info';
      const sub = entry.nodes != null
        ? `${entry.nodes} node${entry.nodes !== 1 ? 's' : ''} · ${this._esc(entry.date)}`
        : this._esc(entry.date);
      info.innerHTML = `<b>${this._esc(entry.name)}</b><span class="lib-date">${sub}</span>`;
      const btns = document.createElement('div');
      btns.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
      const loadBtn = document.createElement('button');
      loadBtn.textContent = 'Load';
      loadBtn.setAttribute('aria-label', `Load ${entry.name}`);
      loadBtn.className = 'btn';
      loadBtn.addEventListener('click', () => this._loadLibraryEntry(entry));

      // Row overflow: the less-common per-entry actions live behind "…" (15b).
      const moreBtn = document.createElement('button');
      moreBtn.appendChild(this._faIcon('ellipsis'));
      moreBtn.setAttribute('aria-label', `More actions for "${entry.name}"`);
      moreBtn.className = 'btn';
      moreBtn.addEventListener('click', (e) => {
        const r = moreBtn.getBoundingClientRect();
        this._openMenu(r.left, r.bottom + 4, (add, sep) => {
          add('Rename…', 'pen', () => this._renameLibraryEntry(row, entry, i));
          add('Duplicate', 'clone', () => {
            const copy = { ...entry, id: this._entryKey(), name: `${entry.name} copy`, date: new Date().toLocaleString() };
            this._mutateStore(this._getLibrary, this._saveLibrary, entry, i,
              (list, at) => list.splice(at + 1, 0, copy), 'the Library');
            this._renderLibraryList();
          });
          add('Export as JSON', 'download', () => {
            const a = Object.assign(document.createElement('a'), {
              href: URL.createObjectURL(new Blob([JSON.stringify(this._libraryData(entry))], { type: 'application/json' })),
              download: `${(entry.name || 'diagram').replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'diagram'}.json`,
            });
            a.click();
          });
          sep();
          add('Delete', 'trash-can', () => {
            this._mutateStore(this._getLibrary, this._saveLibrary, entry, i,
              (list, at) => list.splice(at, 1), 'the Library');
            this._renderLibraryList();
          }, { danger: true });
        });
        e.stopPropagation();
      });

      btns.appendChild(loadBtn);
      btns.appendChild(moreBtn);
      row.appendChild(info);
      row.appendChild(btns);
      el.appendChild(row);
    }
  }

  async _loadLibraryEntry(entry) {
    if (!await this._confirmGuard(`Load "${entry.name}"? Your current diagram will be replaced (Ctrl+Z to undo).`, 'Load from library')) return;
    // Parse + validate on a throwaway Diagram BEFORE wiping the current
    // one, so a corrupt entry can't leave a wrecked diagram behind.
    let data;
    try {
      data = this._libraryData(entry);
      new Diagram().loadJSON(data);
    } catch (err) {
      this._toast(`Could not load "${entry.name}": ${err.message}. Your current diagram is unchanged.`);
      return;
    }
    const prev = this._snapshot();
    this.renderer.batch(() => {
      this._clearAll();
      this.diagram.loadJSON(data);
      this._applyMeta();
      this.engine.reset();
      this.renderer.balls.clear();
      this._clearSparklines();
      this.editor._select(null, null);
      this.renderer.render();
      this.renderer.fitView();
    });
    this._commitReplace(prev);
    this._hideModal('lib-overlay');
  }

  // Rename in place: the row's name swaps for an input; Enter or blur commits,
  // Escape cancels. No native prompt() — matches the app's styled dialogs rule.
  _renameLibraryEntry(row, entry, index) {
    const nameEl = row.querySelector('.lib-info b');
    if (!nameEl) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = entry.name;
    input.className = 'wide-input';
    input.style.marginBottom = '0';
    input.setAttribute('aria-label', 'New name');
    nameEl.replaceWith(input);
    input.focus(); input.select();
    let done = false;
    const commit = (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (save && name && name !== entry.name) {
        this._mutateStore(this._getLibrary, this._saveLibrary, entry, index,
          (list, at) => { list[at].name = name; }, 'the Library');
      }
      this._renderLibraryList();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
      e.stopPropagation();
    });
    input.addEventListener('blur', () => commit(true));
  }
}

App._mixin(AppLibrary);
