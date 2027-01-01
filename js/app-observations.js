// Local, model-authored observations. Keep the file and unselected cells
// in this editor only. No model write until the user accepts the preview.
class AppObservations {
  _observationRecords(text, json) {
    text = text.replace(/^\uFEFF/, '');
    const checkSize = (width, height) => {
      if (width > 32 || height > 5000) throw new Error('Use at most 32 columns and 5,000 records.');
    };
    let headers, rows;
    if (json) {
      const records = JSON.parse(text);
      if (!Array.isArray(records) || !records.length ||
          records.some(r => !r || typeof r !== 'object' || Array.isArray(r)))
        throw new Error('Use a JSON array of records.');
      headers = [...new Set(records.flatMap(r => Object.keys(r)))];
      checkSize(headers.length, records.length);
      rows = records.map(r => headers.map(h => Object.hasOwn(r, h) ? r[h] : null));
    } else {
      // A quoted cell can contain a comma, a line break or doubled quotes.
      const records = [];
      let row = [], cell = '', quoted = false, closed = false;
      for (let i = 0; i <= text.length; i++) {
        const ch = text[i] ?? '\n';
        if (quoted) {
          if (ch !== '"') cell += ch;
          else if (text[i + 1] === '"') { cell += '"'; i++; }
          else { quoted = false; closed = true; }
        } else if (ch === ',' || ch === '\r' || ch === '\n') {
          if (row.length || cell || closed || ch === ',') row.push(cell);
          cell = ''; closed = false;
          checkSize(row.length, Math.max(0, records.length - 1));
          if (ch !== ',' && row.length) { records.push(row); row = []; }
        } else if (closed || (ch === '"' && cell)) throw new Error('Invalid CSV quoting.');
        else if (ch === '"') quoted = true;
        else cell += ch;
      }
      if (quoted) throw new Error('Unclosed CSV quote.');
      headers = (records.shift() || []).map(h => h.trim());
      rows = records;
      const bad = rows.findIndex(r => r.length !== headers.length);
      if (bad >= 0) throw new Error('Check column count in record ' + (bad + 1));
    }
    checkSize(headers.length, rows.length);
    if (!rows.length || headers.length < 2 || headers.some(h => !h.trim()) || new Set(headers).size !== headers.length)
      throw new Error('Use distinct headers for the step and values, followed by records.');
    return { headers, rows };
  }

  _chooseObservations(button, compare = null) {
    const picker = document.createElement('input');
    picker.type = 'file'; picker.accept = '.csv,.json';
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file) return;
      try {
        if (file.size > 1024 * 1024) throw new Error('Choose a file up to 1 MiB.');
        const records = this._observationRecords(await file.text(), /\.json$/i.test(file.name));
        if (button.isConnected) this._previewObservations(button, records, compare, new Date().toISOString());
      } catch (err) {
        this._toast(err instanceof SyntaxError ? 'Invalid JSON records.' : err.message);
      }
    };
    picker.click();
  }

  _previewObservations(button, { headers, rows }, compare, readAt) {
    const panel = document.createElement('div');
    panel.className = 'var-body';
    // A mapping change is not a property edit (including when a run is live).
    panel.addEventListener('change', e => e.stopPropagation());
    button.hidden = true;
    button.after(panel);
    const el = (parent, tag, label, cls) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (label) node.textContent = label;
      parent.appendChild(node);
      return node;
    };
    const field = (parent, label, value) => {
      const input = el(parent, 'input', '', 'var-wide-input');
      input.setAttribute('aria-label', label);
      input.placeholder = label; input.value = value;
      input.oninput = update;
      return input;
    };
    if (compare) el(panel, 'b', 'Held out · ' + compare.label);
    else this._section(panel, 'Local observations', 'custom-vars');
    let key = headers.findIndex(h => h.toLowerCase() === 'step'), byField = false;
    let base = 'Observed';
    if (!compare) {
      while (this._nameTaken(base)) base += '_';
      el(panel, 'div', 'Series name', 'var-field-label');
    }
    const name = compare ? null : field(panel, 'Observation name', base);
    el(panel, 'p', (compare ? 'Choose the step key and one measured column.' : 'Pick the step key, then check the values to keep.') +
      ' Blank, null and ? mean missing.', 'field-label');
    const fields = headers.map((header, i) => {
      const line = el(panel, 'div', '', 'type-row');
      const step = el(line, 'button', 'Step', 'var-chip');
      step.setAttribute('aria-label', 'Step: ' + header);
      step.onclick = () => { key = i; update(); };
      const label = el(line, 'label');
      label.style.overflowWrap = 'anywhere';
      const use = el(label, 'input');
      use.type = compare ? 'radio' : 'checkbox';
      if (compare) use.name = 'observed-column';
      use.onchange = update;
      label.append(' ' + header);
      const options = el(panel, 'div', '', 'type-row');
      const alias = field(options, 'Alias: ' + header, header.trim().replace(/\W+/g, '_'));
      alias.placeholder = 'Column name';
      const unit = field(options, 'Unit: ' + header, '');
      unit.placeholder = 'Unit (optional)';
      return { step, use, options, alias, unit };
    });
    el(panel, 'p', 'Units label the column, not a conversion.', 'field-label');
    const status = el(panel, 'div', '', 'field-label');
    status.setAttribute('role', 'status');
    const sort = el(panel, 'button', 'Sort errors by column', 'var-chip');
    sort.onclick = () => { byField = !byField; update(); };
    const review = compare?.review ? el(panel, 'div', '', 'observation-revision') : null;
    const full = review ? el(panel, 'details') : panel;
    if (review) el(full, 'summary', 'All replacement rows');
    const preview = el(full, 'pre');
    if (review) {
      preview.tabIndex = 0;
      preview.setAttribute('aria-label', 'All replacement rows');
    }
    preview.style.cssText = 'overflow:auto;max-height:12em;font-size:12px;user-select:text';
    el(panel, 'p', compare ? 'Only this kept comparison changes. Saved readings will include the selected data.'
      : 'Apply blocks share links and embeds for this diagram. Files and browser storage keep the data.', 'field-label');
    const cancel = el(panel, 'button', 'Cancel', 'btn');
    cancel.onclick = () => {
      if (compare?.cancel) return compare.cancel();
      panel.remove(); button.hidden = false; button.focus();
    };
    const apply = el(panel, 'button', review ? 'Apply replacement' : compare ? 'Compare' : 'Apply & reset', 'btn btn-primary');
    const app = this;
    function update() {
      const ids = [];
      fields.forEach(({step, use, options}, i) => {
        step.classList.toggle('active', i === key);
        step.setAttribute('aria-pressed', String(i === key));
        use.disabled = i === key;
        if (use.disabled) use.checked = false;
        options.style.display = use.checked && i !== key ? 'flex' : 'none';
        if (use.checked && i !== key) ids.push(i);
      });
      apply.disabled = true;
      sort.hidden = true;
      preview.textContent = '';
      if (review) { review.replaceChildren(); full.hidden = true; }
      if (key < 0 || !ids.length) {
        status.textContent = rows.length + ' records · Choose a step and at least one value';
        return;
      }
      if (ids.some(i => !fields[i].alias.value.trim())) {
        status.textContent = 'Give every selected column a name.';
        return;
      }
      const columns = ids.map(i => [fields[i].alias.value.trim(), fields[i].unit.value.trim()].filter(Boolean).join('_'));
      const errors = [], seen = new Set();
      let missing = 0;
      const values = rows.map((row, r) => [key, ...ids].map(i => {
        const raw = row[i], s = typeof raw === 'string' ? raw.trim() : raw;
        if (i !== key && (s === null || s === '' || s === '?')) { missing++; return null; }
        const n = typeof s === 'number' ? s :
          typeof s === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
        let reason = '';
        if (!Number.isFinite(n)) reason = 'Expected number';
        else if (i === key) {
          if (!Number.isSafeInteger(n) || n < 0) reason = 'Invalid step';
          else if (seen.has(n)) reason = 'Duplicate step';
          seen.add(n);
        }
        if (reason) errors.push({ r, i, reason });
        return n;
      }));
      if (errors.length) {
        status.textContent = errors.length + ' errors · record / column' + (errors.length > 100 ? ' · first 100' : '');
        sort.hidden = errors.length < 2;
        sort.textContent = byField ? 'Sort errors by record' : 'Sort errors by column';
        if (byField) errors.sort((a,b) => a.i - b.i || a.r - b.r);
        preview.textContent = errors.slice(0, 100).map(e => (e.r + 1) + ' / ' + headers[e.i] + ': ' + e.reason).join('\n');
        return;
      }
      const rv = { name: name ? name.value.trim() : base, kind: 'series', columns, rows: values.sort((a,b) => a[0] - b[0]) };
      try {
        validateSeries(rv);
        if (!VALID_IDENT.test(rv.name) || ['step', '__proto__', '__prev'].includes(rv.name))
          throw new Error('Choose a valid series name.');
        if (compare && columns[0].length > 128) throw new Error('Shorten the column name to 128 characters.');
        if (!compare) for (const id of [rv.name, ...tableFields(rv).map(([k]) => k)])
          if (app._nameTaken(id)) throw new Error(id + ' is already used.');
      } catch (e) { status.textContent = e.message; return; }
      preview.textContent = seriesText(rv, '\n');
      const first = rv.rows[0][0], last = rv.rows.at(-1)[0];
      const count = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's');
      status.textContent = 'Steps ' + first + '–' + last + ' · ' + count(rows.length, 'row') + ' · ' +
        count(last - first - (rows.length - 1), 'absent step') + ' · ' + count(missing, 'missing cell');
      if (review) {
        full.hidden = false;
        if (!compare.review(review, columns[0], rv.rows)) return;
      }
      apply.disabled = false;
      return rv;
    }
    apply.onclick = () => {
      const series = update();
      if (!panel.isConnected || !series) return;
      if (compare) {
        compare.attach(series.columns[0], series.rows, readAt);
        return;
      }
      if (document.getElementById('btn-reset').disabled) {
        app._toast('Exit replay before applying observations.');
        return;
      }
      app.diagram.meta.blockSharing = true;
      app.diagram.customVars.push(series);
      document.getElementById('btn-reset').click();
      app._commit();
      app._toast('Observations added · Links and embeds blocked');
    };
    update();
    (name || fields[0].step).focus();
  }
}

App._mixin(AppObservations);
