// Export (SVG / PNG / GIF / CSV) and shareable-URL encoding.
//
// These methods were split out of app.js to keep the App class manageable.
// They are mixed onto App.prototype below, so every call site is unchanged
// (this._x(), window.app._x()). Load order in index.html: after app.js, which
// defines class App; the DOMContentLoaded handler that does `new App()` runs
// only after every sync <script> has executed, so the prototype is complete
// by construction time.

class AppExport {
  // ── Export ────────────────────────────────────────────────────────────────

  // Backs every download in the app: SVG, PNG, CSV, .econ, the standalone
  // module, File > Save, and the three analysis exports. The old ASCII-only
  // class turned every character of a non-Latin name into an underscore and
  // then stripped them, returning a bare ".svg" that the browser renames to
  // "svg.svg", so a Chinese or Japanese diagram lost its name entirely and
  // every export collided on one filename. Accented Latin fared little better
  // ("Economie" losing its leading E). Unicode letters and digits are kept, and
  // an empty stem falls back to "diagram" so the result can never start with a
  // dot: a dotfile also cost .econ its extension, the browser rewriting it to
  // "econ.txt" so it no longer matched the app's own file picker.
  _exportFilename(ext, name = this.diagram.meta.name) {
    const raw = name || 'diagram';
    const stem = raw.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
    return (stem || 'diagram') + '.' + ext;
  }

  // Build a standalone snapshot of the diagram, cloned from the live canvas so
  // exporting never touches what is on screen. The live SVG has no width/
  // height/viewBox (it is sized purely by CSS) and leans on the app stylesheet
  // for fonts and label colors, so serializing it raw yields a file that
  // rasterizes at the 300x150 default and loses its styling. The copy gets
  // explicit dimensions from the content bounds (same extents fitView uses),
  // resolved values in place of CSS custom properties, and only the static
  // layers: no balls, flow badges, temp overlays or selection chrome.
  // Returns { svg, w, h, bg }, or null (after a toast) on an empty canvas.
  _buildExportSVG(pad = 40) {
    const live = document.getElementById('canvas');
    const r = this.renderer;
    const box = r._contentBounds();
    if (!box) { this._toast('Nothing to export yet. Add a node first.'); return null; }
    const x = Math.floor(box.minX - pad), y = Math.floor(box.minY - pad);
    const w = Math.ceil(box.maxX - box.minX) + pad * 2;
    const h = Math.ceil(box.maxY - box.minY) + pad * 2;

    // Render once with the selection cleared so glow filters, reshape handles
    // and resize corners never leak into the file, then restore.
    const sel = r.selectedId, multi = r.selectedIds;
    // `still` leaves out what belongs to a moment (lit wires, changes per step),
    // so the same diagram exports the same whether or not it just ran.
    r.selectedId = null; r.selectedIds = new Set();
    r.still = true;
    r.render();
    const content = svgEl('g');
    for (const layer of [r.groupLayer, r.connLayer, r.nodeLayer, r.chartLayer, r.noteLayer, r.labelLayer])
      content.appendChild(layer.cloneNode(true));
    r.selectedId = sel; r.selectedIds = multi;
    r.still = false;
    r.render();

    const out = svgEl('svg', { width: w, height: h, viewBox: `${x} ${y} ${w} ${h}` });
    const defs = live.querySelector('defs').cloneNode(true);
    // The grid/dot patterns track the live pan/zoom; content exports untransformed.
    for (const p of defs.querySelectorAll('pattern')) p.removeAttribute('patternTransform');
    out.appendChild(defs);
    const bg = r._bgRect.getAttribute('fill') || '#0d0e11';
    out.appendChild(svgEl('rect', { x, y, width: w, height: h, fill: bg }));
    out.appendChild(svgEl('rect', { x, y, width: w, height: h, fill: 'url(#grid)' }));
    out.appendChild(content);

    // Strip the editing affordances that exist regardless of selection.
    for (const el of content.querySelectorAll('.conn-hitbox, .conn-sig, .conn-label-bg, .n-hit, .lvl-trail, .sel-orbit, .conn-handles, .resize-handles, .chart-hover'))
      el.remove();

    // Resolve the styling the live canvas gets from the app stylesheet: the
    // font token in font-family attributes, plus the handful of class rules
    // (css/style.css) that paint node/connection labels.
    const cs = getComputedStyle(document.documentElement);
    const tok = (name) => cs.getPropertyValue(name).trim();
    const font = tok('--font');
    for (const el of out.querySelectorAll('[font-family]'))
      if (el.getAttribute('font-family').startsWith('var(')) el.setAttribute('font-family', font);
    const mono = tok('--mono');
    const style = svgEl('style');
    const halo = `paint-order: stroke; stroke: ${bg}; stroke-width: 4px; stroke-linejoin: round;`;
    // Sizes, weights and fills that css/style.css gives these classes. Anything
    // missing here falls back to the SVG defaults in the file: black, 16px, serif.
    const light = document.getElementById('canvas').classList.contains('light');
    style.textContent = [
      `.n-count { fill: #fff; font-weight: 600; font-family: ${mono}; paint-order: stroke; stroke: rgba(13,14,17,0.55); stroke-width: 3px; stroke-linejoin: round; }`,
      `.n-label, .n-badge, .grp-label, .n-caption, .conn-label { ${halo} }`,
      `.n-label { fill: ${light ? '#1b1e25' : tok('--text-bright')}; font-size: 12.5px; font-weight: 500; font-family: ${font}; }`,
      `.n-badge { fill: ${light ? '#4a5162' : tok('--text-dim')}; font-size: 11px; font-family: ${font}; }`,
      `.n-caption { fill: ${tok('--text-dim')}; font-size: 10.5px; font-weight: 500; font-family: ${mono}; }`,
      `.conn-label { font-family: ${mono}; }`,
    ].join('\n');
    out.insertBefore(style, defs);
    // Vector editors do not resolve CSS variables, so none may reach the file.
    for (const el of out.querySelectorAll('*')) for (const a of [...el.attributes])
      if (a.value.includes('var(')) el.setAttribute(a.name, a.value.replace('var(--cv)', bg).replace(/var\((--[\w-]+)\)/g, (_, k) => tok(k))
        .replace(/^color-mix\(in srgb, (#\w{6}) (\d+)%, (#\w{6})\)$/, (_, over, pct, under) => mixHex(under, over, pct / 100)));
    return { svg: out, w, h, bg };
  }

  _exportSVG() {
    const built = this._buildExportSVG();
    if (!built) return;
    const data = new XMLSerializer().serializeToString(built.svg);
    const blob = new Blob([data], { type: 'image/svg+xml' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: this._exportFilename('svg'),
    });
    a.click();
  }

  // Largest raster scale that still fits inside the browser's canvas limits.
  // Browsers cap both a canvas's longest side and its total area; past either,
  // drawImage silently does nothing and toDataURL hands back a blank image, so
  // a big diagram used to download a 0-byte PNG with no error anywhere.
  // 2x (crisp on high-DPI screens) whenever it fits, less when it does not.
  _pngScale(w, h) {
    const MAX_DIM = 16384;   // conservative across browsers
    const MAX_AREA = 2.0e8;  // Chromium's ceiling is 268,435,456 px
    if (!(w > 0) || !(h > 0)) return 1;
    return Math.max(0.02, Math.min(2, MAX_DIM / w, MAX_DIM / h, Math.sqrt(MAX_AREA / (w * h))));
  }

  // Draw an image to a PNG data URL. Safari allows far less canvas than Chromium,
  // least of all on a phone, and no browser tells its limit. So check that paint
  // landed, and try again at half the area until it does. Null if it never does.
  _rasterize(img, w, h, bg) {
    for (let scale = this._pngScale(w, h), tries = 0; tries < 7; scale /= Math.SQRT2, tries++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(w * scale));
      canvas.height = Math.max(1, Math.floor(h * scale));
      try {
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const href = canvas.toDataURL('image/png');
        if (href.length >= 128 && ctx.getImageData(0, 0, 1, 1).data[3]) return { href, scale };
      } catch { /* no context, or refused to read it back */ }
      canvas.width = canvas.height = 0;   // Safari keeps the memory otherwise
    }
    return null;
  }

  _exportPNG() {
    const built = this._buildExportSVG();
    if (!built) return;
    const { svg, w, h, bg } = built;
    const data = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([data], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const png = this._rasterize(img, w, h, bg);
      URL.revokeObjectURL(url);
      // Better to say so than to hand over an empty file.
      if (!png) {
        this._toast('This diagram is too large to export as PNG. Export SVG instead, which has no size limit.');
        return;
      }
      const { href, scale } = png;
      const a = Object.assign(document.createElement('a'), {
        download: this._exportFilename('png'), href,
      });
      a.click();
      if (scale < 2) {
        this._toast(`This diagram is large, so the PNG was rendered at ${Math.round(scale * 100)}% to stay inside the browser's canvas limit. SVG exports at full size.`);
      }
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  // ── Animated GIF ────────────────────────────────────────────────────────────

  // Rasterize a built export SVG into an <img>.
  _svgImage(svg) {
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('svg did not load')); };
      img.src = url;
    });
  }

  // Animated GIF of the current state plus the next `steps` steps (fewer if
  // a goal ends the run). The run is put back afterwards, so exporting never
  // moves the model on. Frames are the static export layers (counts, labels,
  // charts), not the flowing balls.
  // ponytail: renders and encodes on the main thread (~2 s, ~0.9 MB for 60
  // steps of an 800 px diagram); move encodeGIF to a worker if big diagrams
  // make the page stall.
  async _exportGIF(steps = 60) {
    if (this._gifBusy) return;
    const e = this.engine;
    if (e.running) { this._toast('Pause the run to export a GIF.'); return; }
    const first = this._buildExportSVG();
    if (!first) return;
    this._gifBusy = true;
    this._toast('Rendering GIF…');
    const { w, h, bg } = first;
    const scale = Math.min(1, 800 / w, 600 / h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const state = e.captureState();
    const hooks = [e.onStep, e.onEnd];
    e.onStep = e.onEnd = null;
    e.freshStart();
    const frames = [];
    try {
      let built = first;
      for (let i = 0; i <= steps; i++) {
        if (i > 0) {
          if (e.ended) break;
          e.doStep();
          built = this._buildExportSVG();
        }
        const img = await this._svgImage(built.svg);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
      }
    } catch {
      frames.length = 0;
    } finally {
      [e.onStep, e.onEnd] = hooks;
      e.restoreState(state);
      this.renderer.balls.clear();
      this.renderer.render();
      this._gifBusy = false;
    }
    if (!frames.length) { this._toast('Could not render the GIF. Try Export as PNG.'); return; }
    const gif = encodeGIF(frames, canvas.width, canvas.height, Math.round(100 / Math.max(0.1, e.speed)));
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([gif], { type: 'image/gif' })), download: this._exportFilename('gif'),
    });
    a.click();
    this._toast(`Exported a ${frames.length}-frame GIF`);
  }

  // ── CSV export of the recorded run history ──────────────────────────────────

  _csvCell(s) {
    s = String(s);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // Build a CSV of every tracked node's value at each recorded step.
  _buildCSV() {
    const ids = [];
    for (const n of this.diagram.nodes.values()) {
      if (n.type === NodeType.SOURCE && !n.limited) continue; // infinite sources aren't tracked
      ids.push(n.id);
    }
    const header = ['step', ...ids.map(id => this._csvCell(this.diagram.nodes.get(id)?.label || id))];
    const lines = [header.join(',')];
    for (const h of this.engine.history) {
      lines.push([h.step, ...ids.map(id => h.snap[id] ?? '')].join(','));
    }
    return lines.join('\n');
  }

  _exportCSV() {
    if (!this.engine.history.length) {
      this._toast('Run the simulation first to record history.');
      return;
    }
    const blob = new Blob([this._buildCSV()], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: this._exportFilename('csv'),
    });
    a.click();
  }

  // ── Economy-as-code exports ─────────────────────────────────────────────────

  // Download the diagram as .econ text (the human-readable, diff-friendly
  // format in js/dsl.js). Same File menu family as Save as JSON.
  _exportEcon() {
    const text = dslSerialize(this.diagram.toJSON());
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })),
      download: this._exportFilename('econ'),
    });
    a.click();
    this._toast('Exported as .econ text. Open it back via File, Open file.');
  }

  // Bundle model + engine + this diagram into a standalone JS module (see
  // js/codegen.js). The sources are fetched from our own script files, so this
  // needs the app to be served over HTTP (the normal case).
  async _exportModule() {
    let modelSrc, engineSrc;
    try {
      [modelSrc, engineSrc] = await Promise.all([
        fetch('js/model.js').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }),
        fetch('js/engine.js').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }),
      ]);
    } catch {
      this._toast('Could not read the engine sources. Serve the app over HTTP to export a module.');
      return;
    }
    const mod = buildEconomyModule(this.diagram.toJSON(), modelSrc, engineSrc, { generator: 'the simulations designer' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([mod], { type: 'text/javascript' })),
      download: this._exportFilename('module.js'),
    });
    a.click();
    this._toast('Exported a standalone JS module with a createEconomy() API.');
  }

  // ── Shareable URL ───────────────────────────────────────────────────────────

  // Share links carry the diagram in the hash. #z= is deflate-raw compressed
  // base64url (about 6x shorter: F2P went from 32 KB to 5 KB, short enough to
  // survive chat apps and email). #d= is the older plain base64 JSON; it is
  // still read, and still written where CompressionStream is missing.
  async _encodeDiagram() {
    // Stop before serialization, including the uncompressed fallback.
    if (this.diagram.linksBlocked) return null;
    const json = JSON.stringify(this.diagram.toJSON());
    if (typeof CompressionStream === 'undefined') return 'd=' + btoa(unescape(encodeURIComponent(json)));
    const buf = await new Response(new Blob([json]).stream()
      .pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    let bin = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return 'z=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Is there a share payload in the hash at all (whether or not it decodes)?
  _hashHasDiagram() { return /[#&][dz]=/.test(location.hash); }

  // Parse a diagram out of the current URL hash (#z=… or #d=…), or null if
  // absent or damaged (truncated by a chat app, mistyped, ...).
  async _decodeDiagram() {
    const m = location.hash.match(/[#&]([dz])=([^&]+)/);
    if (!m) return null;
    try {
      const raw = decodeURIComponent(m[2]);
      if (m[1] === 'd') return JSON.parse(decodeURIComponent(escape(atob(raw))));
      const bin = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
      const json = await new Response(new Blob([bytes]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return JSON.parse(json);
    } catch { return null; }
  }

  // Clipboard, else a prompt the user can copy from.
  _copyText(text, done, ask) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => this._toast(done), () => prompt(ask, text));
    } else {
      prompt(ask, text);
    }
  }

  // Links past about 8000 characters still work in a browser's address bar,
  // but chat apps, email clients and some browsers cut or refuse them. The
  // link is copied anyway, with a warning and a better route.
  static LONG_LINK = 8000;
  _longLinkNote(text, done) {
    if (text.length <= AppExport.LONG_LINK) return done;
    return `${done}, but it is long (${text.length.toLocaleString()} characters). Long links may break in some chat apps or browsers, so for this diagram File > Save as JSON is the safer way to share.`;
  }

  // An <iframe> for pasting into a web page: the diagram in embed mode
  // (editing chrome hidden), playing on load (?play; delete it to start paused).
  async _embedCode() {
    const title = this._esc(this.diagram.meta.name || 'Simulation');
    const payload = await this._encodeDiagram();
    if (!payload || this.diagram.linksBlocked) return null;
    const src = location.origin + location.pathname + '?embed&play#' + payload;
    return `<iframe src="${src.replace(/&/g, '&amp;')}" title="${title}" width="100%" height="480" style="border:0" loading="lazy"></iframe>`;
  }

  _blockedLinkNotice() {
    this._toast('Links and embeds blocked for this diagram. Saved files still include the data.');
  }

  async _copyEmbedCode() {
    if (!this.diagram.nodes.size) { this._toast('Nothing to embed yet. Add a node first.'); return; }
    const code = await this._embedCode();
    if (!code || this.diagram.linksBlocked) return this._blockedLinkNotice();
    this._copyText(code, this._longLinkNote(code, 'Embed code copied to clipboard'), 'Copy this embed code:');
  }

  async _shareURL() {
    if (!this.diagram.nodes.size) { this._toast('Nothing to share yet. Add a node first.'); return; }
    const payload = await this._encodeDiagram();
    if (!payload || this.diagram.linksBlocked) return this._blockedLinkNotice();
    const url = location.origin + location.pathname + '#' + payload;
    this._copyText(url, this._longLinkNote(url, 'Share link copied to clipboard'), 'Copy this share link:');
    // Deliberately NOT written into the address bar. The link goes to the
    // clipboard (or the prompt fallback above), which is how it reaches anyone.
    // Putting it in the location hash pinned this tab to that snapshot instead:
    // _initDiagram reads #d= ahead of autosave, so every later reload silently
    // reverted to the moment of sharing and the first commit afterwards
    // overwrote the autosave that still held the newer work.
  }
}

App._mixin(AppExport);
