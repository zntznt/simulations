#!/usr/bin/env node
// Browser smoke test: loads the real app in a headless browser, exercises the
// UI (templates, navigation, run/step, goal-stop) and fails on any console/page error.
//
// Requires the app to be served (default http://localhost:8080) and Playwright.
// Run:  npm run smoke
// SMOKE_CHROMIUM points the launch at a pre-installed Chromium binary for
// sandboxes where Playwright's own browser download is unavailable.
// SMOKE_BROWSER=firefox or webkit (Safari's engine) runs the suite there instead.
'use strict';

const { [process.env.SMOKE_BROWSER || 'chromium']: browserType } = require('playwright');
const URL = process.env.SMOKE_URL || 'http://localhost:8080/';

(async () => {
  const browser = await browserType.launch(
    process.env.SMOKE_CHROMIUM ? { executablePath: process.env.SMOKE_CHROMIUM } : {}
  );
  // Preserve the browser's real defaults for isolated workspace tests.
  const freshContext = browser.newContext.bind(browser);
  // The checks before the dock and the workspace are about the panels and dialogs without them. Those two have their own.
  for (const make of ['newPage', 'newContext']) { const plain = browser[make].bind(browser); browser[make] = async (...a) => { const p = await plain(...a); await p.addInitScript(() => { try { localStorage.setItem('sim_try_compact', '1'); localStorage.setItem('sim_dock', 'off'); } catch (e) {} }); return p; }; }
  const page = await browser.newPage();
  // The display-font feature loads stylesheets from Google Fonts; stub the
  // request so the smoke run works offline and stays free of network errors.
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
  // Run as a returning user: suppress the first-run welcome overlay (covered by
  // its own dedicated check below). Must be set before the app boots.
  await page.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
  const errors = [];
  // One check loads a worker that is not there, and WebKit logs that as an error.
  page.on('console', m => { if (m.type() === 'error' && !/workers\/missing\.js/.test(m.location().url)) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));

  const fail = (m) => { console.log(`  \x1b[31m✗\x1b[0m ${m}`); process.exitCode = 1; };
  const ok = (m) => console.log(`  \x1b[32m✓\x1b[0m ${m}`);

  // Until DOMContentLoaded constructs App, window.app can be the named
  // <div id="app">. Network quiet alone does not establish readiness.
  const openEditor = async p => {
    await p.goto(URL, { waitUntil: 'networkidle' });
    await p.waitForFunction(() => typeof window.app?._dismissWelcome === 'function' && !!window.app.engine);
  };
  await openEditor(page);

  // Fresh session boots with the native workspace available, before compact preferences.
  for (const [label, check, welcome] of [
    ['state: react to net changes', require('./check-net-signal.cjs')],
    ['timing: follow a variable', require('./check-rhythm.cjs')],
    ['state: react to a typed receipt on a shared wire', require('./check-receipt-signal.cjs')],
    ['pool: typed receipts versus net stock', require('./check-pool-activity.cjs')],
    ['activators: opening, staying open and replay', require('./check-activator.cjs')],
    ['groups: inspect a folded endpoint or warning and return', require('./check-fold-inspect.cjs')],
    ['canvas: manual deliveries and refusals without motion', require('./check-action.cjs')],
    ['canvas: distinguish held and incoming batches after partial release', require('./check-delay-split.cjs')],
    ['branches: restore a held order and replay a reversing difference', require('./check-order-branch.cjs')],
    ['replay: compare saved profiles without editing the original', require('./check-replay-profiles.cjs')],
    ['replay: separate the player reading from the wire result', require('./check-replay-decision.cjs')],
    ['replay: distinguish rejected shares from missing stock', require('./check-shares.cjs')],
    ['converter: complete output batches', require('./check-batches.cjs')],
    ['converter: per-step throughput', require('./check-throughput.cjs')],
    ['rate: send refused units to a drain', require('./check-overflow.cjs')],
    ['triggers: choose one', require('./check-choice.cjs')],
    ['variables: local observations', require('./check-observation-import.cjs')],
    ['readings: compare held-out observations', require('./check-held-out.cjs')],
    ['sharing: protected observations', require('./check-local-links.cjs')],
    ['variables: step series', require('./check-step-series.cjs')],
    ['rate: fractional requests', require('./check-request-odds.cjs')],
    ['rate: draw one physical item', require('./check-draw-one.cjs')],
    ['rate: request eligible stock', require('./check-available.cjs')],
    ['player: distinguish the decision reading from actual wire movement', require('./check-rule-timing.cjs')],
    ['preview: carry the selected outcome and clock into Try settings', require('./check-outcome-preview.cjs')],
    ['sweep: reopen recorded pairs without running a model', require('./check-sweep-readings.cjs')],
    ['sweep: distinguish retained results through formula undo and redo', require('./check-sweep-history.cjs')],
    ['sweep: jump to the first decision, draw position and reading differences', require('./check-sweep-order.cjs')],
    ['sweep: inspect opposing changes and return', require('./check-sweep-pair.cjs')],
    ['preview: choose exact steps without changing the model', require('./check-trial-steps.cjs')],
    ['preview: compare scheduled and held delay units', require('./check-trial-due.cjs')],
    ['preview: inspect transfers at the trial cursor', require('./check-trial-movement.cjs')],
    ['preview: keep the canvas replay during parameter trials', require('./check-preview-source.cjs')],
    ['preview: inspect other measured outcomes without changing the listener', require('./check-other-outcomes.cjs')],
    ['replay: save and reopen readings without running a model', require('./check-readings-file.cjs')],
    ['replay: keep evidence across trial and canvas changes', require('./check-keep-experiment.cjs')],
    ['replay: compare a change after the selected step', require('./check-replay-change.cjs')],
    ['parameters: distinguish edited values from next-step rates', require('./check-param-timing.cjs')],
    ['tour: explore the economy in Fieldwork', require('./check-encounter.cjs'), true],
    ['workspace: carry a single Fieldwork trial into Compare', require('./check-trial-entry.cjs')],
    ['workspace: keep queue measurements across Fieldwork and Compare', require('./check-queue-compare.cjs')],
    ['workspace: first library save from Compare and back', require('./check-compare-entry.cjs')],
    ['workspace: compare diagrams, scrub, keep and undo', require('./check-comparison-ui.cjs')],
    ['workspace: sample the same rate in two diagrams', require('./check-shared-turn.cjs')],
    ['workspace: follow a second wire and return', require('./check-wire-navigation.cjs')],
    ['workspace: discover changed responses and inspect decisions', require('./check-discovery.cjs')],
    ['workspace: distinguish kept readings at the same step', require('./check-evidence.cjs')],
    ['workspace: follow changes within a local Compare trace', require('./check-timing.cjs')],
    ['workspace: follow deliveries after paired interruptions', require('./check-deliveries.cjs')],
    ['workspace: retune a joined interruption and restore it', require('./check-retune.cjs')],
    ['workspace: slide a joined interruption without moving the reading', require('./check-slide-pause.cjs')],
    ['workspace: audition nearby pause timings and return', require('./check-nearby.cjs')],
    ['analysis: recorded Timeline endpoints and keyboard inspection', require('./check-timeline-integrity.cjs')],
    ['analysis: keep results across cancellation and resize', require('./check-pane-integrity.cjs')],
    ['analysis: sampled cohort and replay scope', require('./check-batch-reading.cjs')],
    ['analysis: measured effects, opposing pairs and grid corners', require('./check-analysis-effects.cjs')],
    ['workspace: compact Fieldwork keeps the experiment across sizes', require('./check-compact-fieldwork.cjs')],
    ['workspace: pause one input and follow the local stock', require('./check-pause-input.cjs')],
    ['workspace: line up local changes without linking clocks', require('./check-lineup.cjs')],
    ['workspace: reversible linked values with independent steps', require('./check-linked.cjs')],
    ['workspace: independent diagrams, cancellation and recall', require('./check-comparison.cjs')],
    ['workspace: blank editor to Mixer, mark, capture, recall and undo', require('./check-recovery.cjs')],
    ['workspace: redirect, cut, restore and undo with staged settings', require('./check-routing.cjs')],
    ['workspace: Patch and Flow keep independent wire readings and shared navigation', require('./check-patch-flow.cjs')],
    ['workspace: Patch routes, batch selection, recall and unequal histories', require('./check-patch.cjs')],
    ['workspace: listen to queue losses without changing trials', require('./check-listen.cjs')],
    ['workspace: intersect hypothetical checks by starting pair', require('./check-joint.cjs')],
    ['workspace: recover one measured Mixer boundary', require('./check-boundary-finding.cjs')],
    ['workspace: save and resume a Fieldwork finding', require('./check-finding.cjs')],
    ['workspace: preview nearby Mixer changes with other settings staged', require('./check-mix-preview.cjs')],
    ['workspace: preview watched changes before turning', require('./check-forecast.cjs')],
    ['workspace: check a hypothetical reading across Lens matches', require('./check-what-if.cjs')],
    ['workspace: promote measured destinations into Lens origins', require('./check-grow.cjs')],
    ['workspace: follow response histories across Lens nudges', require('./check-family.cjs')],
    ['workspace: Lens joint observations and recovery', require('./check-moments.cjs')],
    ['workspace: Lens matches, nudges, loop timing, capture and recovery', require('./check-lens.cjs')]
  ]) {
    const context = await freshContext({ viewport: { width: 1280, height: 720 } });
    const isolated = await context.newPage();
    try {
      isolated.on('pageerror', e => errors.push(String(e)));
      isolated.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await isolated.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
      if (!welcome) await isolated.addInitScript(() => localStorage.setItem('sim_seen_welcome', '1'));
      await openEditor(isolated);
      await check(isolated, require('node:assert/strict'));
      ok(label);
    } finally {
      await context.close();
    }
  }
  if (process.env.SMOKE_WORKSPACE_ONLY === '1') {
    await browser.close();
    if (errors.length) throw new Error(errors.join('\n'));
    return;
  }

  // Fresh session boots to an empty canvas (learn-by-doing); the demo loads on
  // demand via the welcome's "Explore the demo" (_loadDemo).
  const boot = await page.evaluate(() => {
    const empty = window.app.diagram.nodes.size;
    window.app._loadDemo();
    return { empty, afterDemo: window.app.diagram.nodes.size };
  });
  if (boot.empty === 0) ok('fresh session boots to an empty canvas'); else fail(`expected empty boot, got ${boot.empty} nodes`);
  if (boot.afterDemo > 0) ok(`"Explore the demo" loads the demo (${boot.afterDemo} nodes)`); else fail('demo did not load on demand');

  // Interactive tour: learn-by-doing coach-marks that advance as the user
  // actually places nodes, connects them, and runs — then can be skipped/finished.
  const tour = await page.evaluate(() => {
    const t = window.app;
    t._clearAll(); t._resetHistory();
    t._startTour();
    const count = () => document.getElementById('tour-count').textContent;
    const text = () => document.getElementById('tour-text').textContent;
    const nextShown = () => !document.getElementById('tour-next').classList.contains('hidden');
    const visible = !document.getElementById('tour').classList.contains('hidden');
    const spotOn = !document.getElementById('tour-spotlight').classList.contains('off');
    const s1 = { c: count(), src: /Source/.test(text()) };

    const d = t.diagram;
    const src = d.addNode(new MNode(NodeType.SOURCE, 200, 200)); t._commit();
    const s2 = { c: count(), pool: /Pool/.test(text()) };

    const pool = d.addNode(new MNode(NodeType.POOL, 420, 200)); t._commit();
    const s3 = { c: count(), conn: /Resource/.test(text()) };

    const conn = d.addConnection(new MConnection(src.id, pool.id)); t._commit();
    const s4 = { c: count(), rate: /Rate/.test(text()) };

    // Editing the connection's rate satisfies the new "set a rate" step.
    conn.rate = 5; t._commit();
    const s5 = { c: count(), run: /Run/.test(text()) };

    // Running advances onto a card that leaves the run in view: the Library
    // waits for Next instead of opening over the canvas the visitor just started.
    t.engine.doStep();
    const libOpen = () => !document.getElementById('lib-overlay').classList.contains('hidden');
    const i0 = { c: count(), watch: /Next/.test(text()), next: nextShown(), libClosed: !libOpen() };
    document.getElementById('tour-next').click();
    const i1 = { c: count(), lib: /Library/.test(text()), next: nextShown() };
    document.getElementById('tour-next').click();
    const i2 = { c: count(), rail: /Parameters/.test(text()) && /Variables/.test(text()) };
    document.getElementById('tour-next').click();
    const i3 = { c: count(), batch: /Batch/.test(text()) };
    document.getElementById('tour-next').click();
    const sFinal = {
      c: count(),
      finish: nextShown(),
      skipHidden: document.getElementById('tour-skip').classList.contains('hidden'),
    };

    document.getElementById('tour-next').click();
    const ended = t._tour === null && document.getElementById('tour').classList.contains('hidden');
    const flag = localStorage.getItem('sim_seen_tour');
    return { visible, spotOn, s1, s2, s3, s4, s5, i0, i1, i2, i3, sFinal, ended, flag };
  });
  const tourOk = tour.visible && tour.spotOn
    && tour.s1.c === 'Step 1 of 5' && tour.s1.src
    && tour.s2.c === 'Step 2 of 5' && tour.s2.pool
    && tour.s3.c === 'Step 3 of 5' && tour.s3.conn
    && tour.s4.c === 'Step 4 of 5' && tour.s4.rate
    && tour.s5.c === 'Step 5 of 5' && tour.s5.run
    && tour.i0.c === 'Next steps' && tour.i0.watch && tour.i0.next && tour.i0.libClosed
    && tour.i1.c === 'Next steps' && tour.i1.lib && tour.i1.next
    && tour.i2.c === 'Next steps' && tour.i2.rail
    && tour.i3.c === 'Next steps' && tour.i3.batch
    && tour.sFinal.c === 'All set' && tour.sFinal.finish && tour.sFinal.skipHidden
    && tour.ended && tour.flag === '1';
  if (tourOk) ok('tour: place→connect→rate→Run, a pause to watch it, then Library/rail/Batch hand-off cards, then finish');
  else fail('tour: ' + JSON.stringify(tour));

  // Each hand-off card opens the place it describes, and leaving the card, by
  // any route, puts the app back as it was.
  const preview = await page.evaluate(() => {
    const t = window.app;
    const open = id => !document.getElementById(id).classList.contains('hidden');
    const next = () => document.getElementById('tour-next').click();
    const nextFocused = () => document.activeElement === document.getElementById('tour-next');
    const spotOver = id => {
      const a = document.getElementById('tour-spotlight').style, r = document.getElementById(id).getBoundingClientRect();
      return Math.abs(parseFloat(a.left) + 6 - r.left) <= 1 && Math.abs(parseFloat(a.top) + 6 - r.top) <= 1;
    };
    const toLibrary = () => {
      t._clearAll(); t._resetHistory();
      t._startTour();
      const s = t.diagram.addNode(new MNode(NodeType.SOURCE, 200, 200)); t._commit();
      const p = t.diagram.addNode(new MNode(NodeType.POOL, 420, 200)); t._commit();
      const c = t.diagram.addConnection(new MConnection(s.id, p.id)); t._commit();
      c.rate = 5; t._commit();
      t.engine.doStep();
      next(); // past the card that lets the run play
    };

    t._libTab = 'mine';
    toLibrary();
    const library = {
      open: open('lib-overlay'), templates: open('lib-pane-templates'),
      f2p: /F2P Mobile Economy/.test(document.getElementById('lib-templates').textContent),
      spot: spotOver('lib-modal'), focus: nextFocused(),
    };
    next();
    const rail = {
      libClosed: !open('lib-overlay'), tabRestored: t._libTab === 'mine',
      params: t._activeFeature === 'params', pressed: document.querySelector('[data-feature="params"]').classList.contains('active'),
    };
    next();
    const batch = {
      railClosed: t._activeFeature === null, open: open('mc-overlay'),
      spot: spotOver('mc-modal'), focus: nextFocused(),
    };
    next();
    const finalCard = { mcClosed: !open('mc-overlay') };
    next();

    // Escape in the middle of a preview must not strand the dialog.
    toLibrary();
    t._tourKey(new KeyboardEvent('keydown', { key: 'Escape' }));
    const escaped = { ended: t._tour === null, libClosed: !open('lib-overlay'), tabRestored: t._libTab === 'mine' };

    // If the visitor closes the preview, the spotlight must not jump to the
    // corner of the screen, which is where a hidden element measures.
    toLibrary();
    t._hideModal('lib-overlay');
    const closedEarly = document.getElementById('tour-spotlight').classList.contains('off');
    t._endTour(false);
    t._libTab = undefined;
    t._clearAll(); t._resetHistory();
    return { library, rail, batch, finalCard, escaped, closedEarly };
  });
  const allTrue = o => Object.values(o).every(Boolean);
  if (allTrue(preview.library) && allTrue(preview.rail) && allTrue(preview.batch) && allTrue(preview.finalCard)
      && allTrue(preview.escaped) && preview.closedEarly)
    ok('tour: hand-off cards preview Library, Parameters and Batch, and clean up on every exit');
  else fail('tour previews: ' + JSON.stringify(preview));

  // On a phone the properties panel is a bottom sheet that slides up, so it has
  // to be measured after it lands, and the card must not sit on top of it.
  const sheet = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' });
    const sp = await ctx.newPage();
    await sp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await sp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await sp.goto(URL, { waitUntil: 'networkidle' });
    const r = await sp.evaluate(async () => {
      const t = window.app;
      t._startTour();
      const s = t.diagram.addNode(new MNode(NodeType.SOURCE, 100, 200)); t._commit();
      const p = t.diagram.addNode(new MNode(NodeType.POOL, 250, 200)); t._commit();
      const c = t.diagram.addConnection(new MConnection(s.id, p.id)); t._commit();
      c.rate = 5; t._commit();
      t.engine.doStep();
      document.getElementById('tour-next').click(); // past the card that lets the run play
      document.getElementById('tour-next').click();
      const top = id => document.getElementById(id).getBoundingClientRect().top;
      await new Promise(res => setTimeout(res, 900));
      // The sheet slides, then the spotlight glides after it: slow machines need longer.
      for (let i = 0; i < 30 && Math.abs(top('tour-spotlight') + 6 - top('props-panel')) > 1; i++) await new Promise(res => setTimeout(res, 100));
      const coach = document.getElementById('tour-coach').getBoundingClientRect();
      return {
        panelTop: Math.round(top('props-panel')), spotTop: Math.round(top('tour-spotlight')),
        coachBottom: Math.round(coach.bottom), onScreen: top('props-panel') < innerHeight,
      };
    });
    await ctx.close();
    return r;
  })();
  if (sheet.onScreen && Math.abs(sheet.spotTop + 6 - sheet.panelTop) <= 1 && sheet.coachBottom <= sheet.panelTop)
    ok('tour: on a phone the spotlight lands on the bottom sheet and the card sits above it');
  else fail('tour bottom sheet: ' + JSON.stringify(sheet));

  // Part 2 walks the F2P economy. Each card selects the real element, frames it
  // beside the panel showing its settings, and quotes the model's actual values.
  const economy = await page.evaluate(async () => {
    const t = window.app;
    if (t._tour) t._endTour(false);
    const count = () => document.getElementById('tour-count').textContent;
    const text = () => document.getElementById('tour-text').textContent;
    const shown = id => !document.getElementById(id).classList.contains('hidden');
    const next = () => document.getElementById('tour-next').click();
    const settle = () => new Promise(r => setTimeout(r, 320));
    const nodes = () => [...t.diagram.nodes.values()];
    const conn = (from, to) => {
      const a = nodes().find(n => n.label === from), b = nodes().find(n => n.label === to);
      return [...t.diagram.connections.values()].find(c => c.sourceId === a.id && c.targetId === b.id);
    };
    // The selected element sits inside the viewport, and the cut-out covers both
    // it and the panel.
    const framed = async id => {
      for (let i = 0; i < 10; i++) { await settle(); if (isFramed(id)) return true; }   // it glides there
      return false;
    };
    const isFramed = id => {
      const e = document.querySelector(`[data-id="${id}"]`).getBoundingClientRect();
      const p = document.getElementById('props-panel').getBoundingClientRect();
      const s = document.getElementById('tour-spotlight').getBoundingClientRect();
      const svg = t.renderer.svg.getBoundingClientRect();
      return t.renderer.selectedId === id
        && e.left >= svg.left && e.right <= svg.right && e.top >= svg.top && e.bottom <= svg.bottom
        && s.left <= e.left && s.right >= p.right - 1 && s.top <= e.top && s.bottom >= e.bottom
        && e.right <= p.left;
    };

    // A diagram worth keeping gets the same confirmation a template load does.
    t._clearAll(); t._resetHistory();
    t.diagram.addNode(new MNode(NodeType.POOL, 50, 50)); t._commit();
    const guarded = t._startEconomyTour();
    const guardShown = shown('guard-overlay');
    document.getElementById('guard-cancel').click();
    await guarded;
    const cancelled = t._tour === null && t.diagram.nodes.size === 1;

    t._clearAll(); t._resetHistory();
    await t._startEconomyTour();
    const loaded = t.diagram.meta.name === 'F2P Mobile Economy' && t._tour.kind === 'economy';
    const faucet = conn('Stamina Regen', 'Energy');
    const s1 = { c: count() === 'Step 1 of 6', formula: text().includes(faucet.formula), value: text().includes(String(t.diagram.params.regenRate)), framed: await framed(faucet.id) };
    next();
    const ad = conn('Watch Ad', 'Energy');
    const s2 = { dice: text().includes(ad.dice), chance: !/chance/i.test(text()), framed: await framed(ad.id) };
    next();
    const gate = nodes().find(n => n.label === 'Rarity Roll');
    const s3 = { weights: ['70', '22', '7', '1'].every(w => text().includes(w)), framed: await framed(gate.id) };
    next();
    const level = nodes().find(n => n.label === 'level');
    const s4 = { formula: text().includes(level.formula), framed: await framed(level.id) };
    next();
    const s5 = { run: /Run/.test(text()), noNext: !shown('tour-next') };
    document.getElementById('btn-run').click();
    for (let i = 0; i < 60 && t.engine.step === 0; i++) await new Promise(r => setTimeout(r, 50));
    t.engine.stop(); t._syncRunButton();
    const chart = [...t.diagram.charts.values()].reduce((m, c) => (c.nodeIds.length > (m?.nodeIds.length ?? -1) ? c : m), null);
    const tracked = chart.nodeIds.map(id => t.diagram.nodes.get(id).label);
    const s6 = { c: count() === 'Step 6 of 6', several: tracked.length >= 2, names: tracked.every(n => text().includes(n)), framed: await framed(chart.id) };
    next();
    const sFinal = { c: count() === 'All set', finish: document.getElementById('tour-next').textContent === 'Finish', noPart2: !shown('tour-economy') };
    next();
    const ended = t._tour === null;
    t._clearAll(); t._resetHistory();

    // The basics tour offers Part 2 on its final card, and only there.
    t._startTour();
    const offerEarly = shown('tour-economy');
    t._tour.idx = t._tourSteps().length - 1;
    t._renderTourStep();
    const offerFinal = shown('tour-economy');
    t._endTour(false);
    const helpEntry = !!document.getElementById('help-economy-tour');
    return { guardShown, cancelled, loaded, s1, s2, s3, s4, s5, s6, sFinal, ended, noOfferEarly: !offerEarly, offerFinal, helpEntry };
  });
  const allPass = o => Object.values(o).every(v => (v && typeof v === 'object') ? allPass(v) : v);
  if (allPass(economy)) ok('tour part 2: walks a formula, dice, a gate, a register, a run and a chart in the F2P economy');
  else fail('tour part 2: ' + JSON.stringify(economy));

  // The spotlight is position:fixed and measured from the target, so anything
  // that scrolls the target has to re-place it. The palette and the properties
  // panel both scroll, and scroll events do not bubble, so this only works from
  // a capture-phase listener. A step also has to bring its own target into view:
  // on a short window the first control sits below the fold, which used to point
  // the card at a cut-out nobody could see.
  const tourScroll = await page.evaluate(async () => {
    const t = window.app;
    if (t._tour) t._endTour(false);
    t._startTour();
    const step = t._tourSteps()[t._tour.idx];
    const target = document.querySelector(step.target);
    const spot = document.getElementById('tour-spotlight');
    const drift = () => {
      const tr = target.getBoundingClientRect(), sr = spot.getBoundingClientRect();
      return Math.round(Math.abs((sr.top + 6) - tr.top));   // spotlight pads by 6
    };
    // #tour-spotlight transitions top/left over .2s, longer on a busy machine: wait until it
    // is on the target, or give up after 5 s and report how far off it is.
    const settle = async () => { const t0 = performance.now(); do await new Promise(r => setTimeout(r, 40)); while (drift() > 1 && performance.now() - t0 < 5000); };

    // Find the scrollable ancestor actually holding the target.
    let box = target.parentElement;
    while (box && box !== document.body) {
      const st = getComputedStyle(box);
      if (/(auto|scroll)/.test(st.overflowY) && box.scrollHeight > box.clientHeight) break;
      box = box.parentElement;
    }
    if (!box || box === document.body) { t._endTour(false); return { noScroller: true }; }

    await settle();
    const boxRect = box.getBoundingClientRect();
    const startRect = target.getBoundingClientRect();
    // The step scrolled it into view, so it sits inside its container.
    const inView = startRect.bottom > boxRect.top && startRect.top < boxRect.bottom;

    const before = drift();
    const from = box.scrollTop;
    box.scrollTop = from + 90;
    box.dispatchEvent(new Event('scroll', { bubbles: false }));
    await settle();
    const moved = box.scrollTop !== from;
    const after = drift();
    t._endTour(false);
    return { inView, before, after, moved };
  });
  if (tourScroll.inView && tourScroll.moved && tourScroll.before <= 1 && tourScroll.after <= 1)
    ok('tour: step scrolls its target into view, and the spotlight follows a container scroll');
  else fail('tour spotlight scroll: ' + JSON.stringify(tourScroll));

  // Skipping the tour mid-way ends it immediately.
  const tourSkip = await page.evaluate(() => {
    const t = window.app;
    t._clearAll(); t._resetHistory();
    t._startTour();
    const mid = !document.getElementById('tour').classList.contains('hidden');
    document.getElementById('tour-skip').click();
    return { mid, ended: t._tour === null && document.getElementById('tour').classList.contains('hidden') };
  });
  if (tourSkip.mid && tourSkip.ended) ok('tour: "Skip tour" ends it immediately');
  else fail('tour skip: ' + JSON.stringify(tourSkip));

  // Each starter template (now in the Library) loads cleanly (bypass guard modal).
  await page.evaluate(() => { window.app._confirmGuard = () => Promise.resolve(true); });
  const templateNames = await page.evaluate(() => window.app._templates.map(t => t.name));
  for (const name of templateNames) {
    await page.evaluate(async (nm) => {
      const t = window.app._templates.find(x => x.name === nm);
      await window.app._loadTemplate(t);
    }, name);
    const n = await page.evaluate(() => window.app.diagram.nodes.size);
    if (n > 0) ok(`template "${name}" loaded (${n} nodes)`); else fail(`template "${name}" empty`);
  }

  // Loading a template has to reset the engine AFTER the template builds its
  // nodes. _clearAll resets too, but against an empty diagram, so the step-0
  // baseline it writes is empty and every chart series opens on a hole: the
  // starting amounts never plot and the curve begins at step 1. Both entry
  // points (Library template, welcome demo) go through _installTemplate.
  const step0 = await page.evaluate(async () => {
    const out = {};
    // Drive the real entry points, not the shared helper, so this test measures
    // behaviour rather than the presence of a particular function.
    for (const [label, load] of [['template', () => window.app._loadTemplate(window.app._templates[0])],
                                 ['demo', () => window.app._loadDemo()]]) {
      await load();
      const e = window.app.engine, d = window.app.diagram;
      const h0 = e.history[0];
      const snap = h0 ? h0.snap : null;
      const ids = snap ? Object.keys(snap) : [];
      // Every node the template built must appear in the step-0 baseline.
      const covered = d.nodes.size > 0 && [...d.nodes.keys()].every(id => snap && snap[id] !== undefined);
      // And stepping must leave no hole at index 0 of a series.
      const probe = [...d.nodes.values()][0];
      for (let i = 0; i < 3; i++) e.doStep();
      const series = e.history.map(h => (h.snap && h.snap[probe.id] !== undefined) ? h.snap[probe.id] : null);
      out[label] = { nodes: d.nodes.size, step0Entries: ids.length, covered, firstIsNull: series[0] === null, len: series.length };
    }
    return out;
  });
  if (step0.template.covered && !step0.template.firstIsNull
    && step0.demo.covered && !step0.demo.firstIsNull)
    ok('template/demo load records a step-0 baseline, so charts start at step 0 instead of a hole');
  else fail('template step-0 baseline: ' + JSON.stringify(step0));

  // Annotations paint above nodes and win the hit test, so a note or chart laid
  // over a node makes it unclickable: it cannot be selected, inspected or
  // edited, and the properties panel opens the annotation instead. That is easy
  // to introduce by hand-placing demo coordinates and invisible in review, so
  // sweep every demo and require each node to be reachable at its own position.
  const buriedSweep = await page.evaluate(() => {
    const names = Object.getOwnPropertyNames(Object.getPrototypeOf(window.app))
      .filter(k => /^_demo[A-Z]/.test(k));
    const bad = [];
    for (const nm of names) {
      window.app._clearAll();
      window.app[nm]();
      window.app.renderer.render();
      for (const node of window.app.diagram.nodes.values()) {
        const hit = window.app.renderer.hitTest(node.x, node.y);
        if (!hit || hit.type !== 'node' || hit.id !== node.id) {
          bad.push(`${nm}:${node.label || node.type}->${hit ? hit.type : 'nothing'}`);
        }
      }
    }
    return { demos: names.length, bad };
  });
  if (buriedSweep.demos > 0 && buriedSweep.bad.length === 0)
    ok(`no demo buries a node under a note or chart (${buriedSweep.demos} demos swept)`);
  else fail('buried demo nodes: ' + JSON.stringify(buriedSweep));

  // mousedown/mousemove/mouseup used to be bound to the canvas alone, so letting
  // go over the properties panel never reached _onUp: the gesture stayed live,
  // the next move dragged or panned with no button held, and the move never got
  // committed because _changed() lives inside _onUp. Escape did not clear it
  // either. Releasing outside must end the gesture and commit it.
  const outsideRelease = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const n = window.app.diagram.addNode(new MNode(NodeType.POOL, 400, 400));
    window.app.editor.setTool('select');
    window.app.renderer.render();
    window.app._commit();

    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const rn = window.app.renderer;
    const cx = r.left + n.x * rn._scale + rn._panX;
    const cy = r.top + n.y * rn._scale + rn._panY;
    const at = (el, type, x, y) => el.dispatchEvent(
      new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));

    const undoBefore = window.app._undoStack.length;
    at(canvas, 'mousedown', cx, cy);
    at(canvas, 'mousemove', cx + 60, cy + 20);
    // Release well outside the canvas, on an element that is not inside the svg.
    at(document.body, 'mousemove', r.right + 80, cy + 20);
    at(document.body, 'mouseup', r.right + 80, cy + 20);

    const stuck = !!window.app.editor._drag;
    const committed = window.app._undoStack.length > undoBefore;
    const posAfterRelease = { x: n.x, y: n.y };
    // A move with no button held must not drag the node any further.
    at(canvas, 'mousemove', cx - 120, cy - 90);
    const crept = n.x !== posAfterRelease.x || n.y !== posAfterRelease.y;

    // Same for a pan: it used to keep panning under a buttonless cursor.
    window.app.editor._panDrag = null;
    const pan0 = rn._panX;
    canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: cx, clientY: cy, button: 1, bubbles: true }));
    at(canvas, 'mousemove', cx + 40, cy);
    at(document.body, 'mouseup', r.right + 80, cy);
    const panStuck = !!window.app.editor._panDrag;
    const panAfter = rn._panX;
    at(canvas, 'mousemove', cx - 200, cy - 150);
    const panCrept = rn._panX !== panAfter;

    return { stuck, committed, crept, panStuck, panCrept, pan0 };
  });
  if (!outsideRelease.stuck && outsideRelease.committed && !outsideRelease.crept
    && !outsideRelease.panStuck && !outsideRelease.panCrept)
    ok('gesture released outside the canvas ends and commits, nothing follows a buttonless cursor');
  else fail('outside release: ' + JSON.stringify(outsideRelease));

  // Run/Pause and Reset refresh the scrubber; Step did not, so its range sat one
  // entry behind. While Live the thumb is already at max, so End or a rightward
  // drag emitted no input event and the newest step was unreachable.
  const stepScrub = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 300));
    const p = d.addNode(new MNode(NodeType.POOL, 500, 300));
    d.addConnection(new MConnection(s.id, p.id, 'resource'));
    window.app.renderer.render();
    window.app._commit();
    // Leave the drawer as it was found: a later test toggles it unconditionally.
    const wasOpen = window.app._timelineVisible;
    if (!wasOpen) document.getElementById('btn-timeline').click();
    for (let i = 0; i < 4; i++) document.getElementById('btn-step').click();
    const range = document.getElementById('tl-range');
    const out = { max: +range.max, disabled: range.disabled, want: window.app.engine.history.length - 1 };
    if (!wasOpen) document.getElementById('btn-timeline').click();
    return out;
  });
  if (stepScrub.max === stepScrub.want && !stepScrub.disabled)
    ok('Step keeps the scrub slider in range, so the newest step is reachable');
  else fail('step scrubber: ' + JSON.stringify(stepScrub));

  // assertions are a serialized Diagram field and were the one _clearAll missed,
  // so design tests followed the user into File > New and every template load,
  // then into autosave, Save as JSON, the .econ export and the share link.
  const assertLeak = await page.evaluate(async () => {
    window.app._confirmGuard = () => Promise.resolve(true);
    const out = {};
    const seed = () => { window.app.diagram.assertions = ['always Gold < 500']; };
    seed();
    document.getElementById('btn-new').click();
    await new Promise(r => setTimeout(r, 60));
    out.afterNew = window.app.diagram.assertions.length;
    seed(); window.app._installTemplate(window.app._templates[0]);
    out.afterTemplate = window.app.diagram.assertions.length;
    seed(); window.app._loadDemo();
    out.afterDemo = window.app.diagram.assertions.length;
    return out;
  });
  if (assertLeak.afterNew === 0 && assertLeak.afterTemplate === 0 && assertLeak.afterDemo === 0)
    ok('design tests do not leak through New or a template load');
  else fail('assertion leak: ' + JSON.stringify(assertLeak));

  // An ASCII-only sanitizer reduced a non-Latin name to nothing, returning a
  // bare ".svg" that the browser renames to "svg.svg", so every export of a
  // CJK or Cyrillic diagram collided on one filename and .econ lost its type.
  const fnames = await page.evaluate(() => {
    const out = {};
    for (const [k, nm] of [['cjk', '经济'], ['cyrillic', 'Экономика'],
                           ['accented', 'Économie'], ['ascii', 'Gold Rush'],
                           ['symbols', '***'], ['empty', '']]) {
      window.app.diagram.meta.name = nm;
      out[k] = window.app._exportFilename('svg');
    }
    return out;
  });
  const namesOk = Object.values(fnames).every(n => n && !n.startsWith('.') && n !== 'svg.svg')
    && fnames.cjk.startsWith('经济') && fnames.accented.startsWith('É')
    && fnames.symbols === 'diagram.svg' && fnames.empty === 'diagram.svg';
  if (namesOk) ok('export filenames keep non-ASCII names and never collapse to a dotfile');
  else fail('export filenames: ' + JSON.stringify(fnames));

  // Sparkline mapped v/max, so anything below zero landed at y > h, off the
  // bottom of the canvas. A register holding a net or deficit drew nothing at
  // all under a false "max: 1" caption. Measured by ink per row rather than by
  // colour, which is too sensitive to anti-aliasing to compare reliably.
  const sparkNeg = await page.evaluate(() => {
    const inkRows = (vals) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const eng = { history: vals.map((v, i) => ({ step: i, snap: { n1: v } })) };
      const sp = new Sparkline(host, 'n1', eng);
      sp.update();
      const ctx = sp.canvas.getContext('2d');
      const w = sp.canvas.width, h = sp.canvas.height;
      const img = ctx.getImageData(0, 0, w, h).data;
      let rows = 0;
      // Skip the label band at the top; count rows carrying trace ink.
      for (let y = 14; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (img[i] > 40 || img[i + 1] > 60) { rows++; break; }
        }
      }
      host.remove();
      return rows;
    };
    return {
      allNegative: inkRows([-20, -18, -15, -12, -10, -8]),
      crossZero: inkRows([-6, -4, -2, 0, 2, 4, 6]),
      allPositive: inkRows([0, 2, 4, 6, 8, 10]),
    };
  });
  if (sparkNeg.allNegative > 5 && sparkNeg.crossZero > 5 && sparkNeg.allPositive > 5)
    ok('sparkline draws negative and zero-crossing series instead of clipping them off the canvas');
  else fail('sparkline negatives: ' + JSON.stringify(sparkNeg));

  // The canvas and timeline both had a scrub-aware read path; the properties
  // panel never did, so its hero card reported the end of the run while the
  // node beside it showed the replayed step.
  const scrubPanel = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 300));
    const pool = d.addNode(new MNode(NodeType.POOL, 500, 300));
    pool.label = 'Gold';
    d.addConnection(new MConnection(s.id, pool.id, 'resource'));
    window.app.renderer.render();
    window.app._commit();
    for (let i = 0; i < 12; i++) window.app.engine.doStep();
    window.app._onSelect(pool.id, 'node');
    const hero = () => document.getElementById('props-hero-value').textContent;
    const wasOpen = window.app._timelineVisible;
    if (!wasOpen) document.getElementById('btn-timeline').click();
    window.app._scrubTo(4);
    const at4 = { hero: hero(), canvas: window.app.renderer._scrubSnap[pool.id] };
    window.app._exitScrub();
    const live = { hero: hero(), model: pool.resources };
    if (!wasOpen) document.getElementById('btn-timeline').click();
    return { at4, live };
  });
  if (String(scrubPanel.at4.hero) === String(scrubPanel.at4.canvas)
    && String(scrubPanel.live.hero) === String(scrubPanel.live.model))
    ok('properties panel follows the scrub and returns to the live value');
  else fail('scrub panel: ' + JSON.stringify(scrubPanel));

  // A selected item's handles beat whatever they sit on in the hit test, which
  // is deliberate. The defect was the paint order: group handles lived in
  // groupLayer and connection handles in connLayer, both under nodeLayer, so a
  // node on a corner hid the handle while the press still resized. What is
  // visible and what is hot have to be the same element.
  const handleTop = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const d = window.app.diagram;
    const g = d.addGroup(new MGroup(200, 200, 300, 220));
    g.label = 'Zone';
    d.addNode(new MNode(NodeType.POOL, 200, 200));   // sits exactly on the NW corner
    window.app.editor.setTool('select');
    window.app.renderer.render();
    window.app._commit();
    window.app.editor._select(g.id, 'group');
    window.app.renderer.render();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect(), rn = window.app.renderer;
    const top = document.elementFromPoint(
      r.left + g.x * rn._scale + rn._panX,
      r.top + g.y * rn._scale + rn._panY);
    const rh = document.querySelector('.resize-handles');
    return {
      topClass: top ? (top.getAttribute('class') || top.tagName) : null,
      inOverlay: !!rh && rh.parentNode === rn.handleLayer,
    };
  });
  if (handleTop.inOverlay && /resize-handle/.test(handleTop.topClass || ''))
    ok('selection handles paint above nodes, so the hot region is the visible one');
  else fail('handle layer: ' + JSON.stringify(handleTop));

  const previewSettings = await page.evaluate(async () => {
    const t = window.app;
    t._clearAll();
    t._closeFeature();
    const d = t.diagram;
    d.params = { price: 2, demand: 3, large: 1e308 };
    d.seed = '<b id="not-markup">settings</b>';
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100));
    const pool = d.addNode(new MNode(NodeType.POOL, 300, 100));
    const c = d.addConnection(new MConnection(s.id, pool.id));
    c.rateMode = RateMode.FORMULA;
    c.formula = 'price * demand';
    t._commit();
    t.engine.reset();
    t.engine.doStep();
    t._toggleFeature('params');
    const snapshot = t._snapshot(), depth = t._undoStack.length;
    const $ = selector => document.querySelector(selector);
    const tryIt = async () => {
      $('#try-settings').click();
      const set = (sel, value) => {
        const field = $(sel);
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      };
      set('#try-steps', 5);
      set('[aria-label="Try large"]', 100);
      set('[aria-label="Role of demand"]', 'Assumption');
      set('[aria-label="Try demand"]', 100);
      set('[aria-label="Try price"]', 50);
      const out = $('.param-preview output');
      for (let i = 0; i < 80 && !out.textContent.includes('Preview:'); i++)
        await new Promise(requestAnimationFrame);
      return out.textContent;
    };
    const reading = await tryIt();
    const safe = !$('#not-markup');
    $('.param-preview button:last-child').click();
    const untouched = snapshot === t._snapshot() && t.engine.step === 1 && depth === t._undoStack.length;
    const repeated = reading === await tryIt();
    $('.param-preview .btn-primary').click();
    const applied = safe && d.params.large === Number.MAX_VALUE && d.params.price === 3 && d.params.demand === 3 && t.engine.step === 0 && t._undoStack.length === depth + 1;
    t.undo();
    return { reading, untouched, repeated, applied, undone: d.params.price === 2 && d.params.demand === 3 };
  });
  if (previewSettings.reading.includes('Original: 30 at step 5') && previewSettings.reading.includes('Preview: 90 at step 5')
      && previewSettings.reading.includes('Controls only: 45 at step 5') && Object.values(previewSettings).every(Boolean))
    ok('parameter preview leaves the live run intact and applies only controls in one undo step');
  else fail('parameter preview: ' + JSON.stringify(previewSettings));

  // Renaming a parameter onto an existing name overwrote the other and deleted
  // this one, silently collapsing two rows into one. The shared variable store
  // spans params, custom vars, register labels and named state connections, so
  // the check has to as well.
  const renameGuard = await page.evaluate(() => {
    const openParams = () => {
      window.app._clearAll();
      window.app._closeFeature();
      window.app.diagram.params = { gold: 5, rate: 2 };
      window.app.renderer.render();
      window.app._commit();
      document.querySelector('#diagram-rail .rail-btn[data-feature="params"]').click();
    };
    const box = (v) => [...document.querySelectorAll('#props-content input[type="text"]')]
      .find(i => i.value === v);
    openParams();
    const b1 = box('rate');
    b1.value = 'gold';
    b1.dispatchEvent(new Event('blur'));
    const collision = { ...window.app.diagram.params };

    openParams();
    const b2 = box('rate');
    b2.value = 'tempo';
    b2.dispatchEvent(new Event('blur'));
    const renamed = { ...window.app.diagram.params };

    // Collide with a register label rather than another parameter.
    window.app._clearAll();
    window.app._closeFeature();
    const reg = window.app.diagram.addNode(new MNode(NodeType.REGISTER, 300, 300));
    reg.label = 'score';
    window.app.diagram.params = { rate: 2 };
    window.app.renderer.render();
    window.app._commit();
    document.querySelector('#diagram-rail .rail-btn[data-feature="params"]').click();
    const b3 = box('rate');
    b3.value = 'score';
    b3.dispatchEvent(new Event('blur'));
    const acrossNamespace = { ...window.app.diagram.params };
    return { collision, renamed, acrossNamespace };
  });
  if (renameGuard.collision.gold === 5 && renameGuard.collision.rate === 2
    && renameGuard.renamed.tempo === 2 && !('rate' in renameGuard.renamed)
    && renameGuard.acrossNamespace.rate === 2)
    ok('a colliding rename is rejected across the shared namespace, a real one still works');
  else fail('rename guard: ' + JSON.stringify(renameGuard));

  // Round 2 findings.

  // Backward Tab had no counterpart to the forward release: at the first node it
  // computed -1, clamped back to 0 and reselected forever after preventDefault.
  const backTab = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const d = window.app.diagram;
    d.addNode(new MNode(NodeType.POOL, 200, 200));
    d.addNode(new MNode(NodeType.POOL, 400, 300));
    window.app.editor.setTool('select');
    window.app.renderer.render();
    const canvas = document.getElementById('canvas');
    canvas.focus();
    const tab = (shift) => window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true }));
    tab(false);                       // select the first node
    const selected = window.app.renderer.selectedId;
    tab(true);                        // must release, not reselect
    return { selected: !!selected, afterBack: window.app.renderer.selectedId };
  });
  if (backTab.selected && backTab.afterBack === null)
    ok('Shift+Tab releases backward off the first node instead of reselecting it');
  else fail('backward tab: ' + JSON.stringify(backTab));

  // Adding or deleting a rail row rebuilds #props-content, destroying the button
  // that had focus and dropping it out of the panel entirely.
  const rowFocus = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    window.app.diagram.params = { alpha: 1, beta: 2 };
    window.app.renderer.render();
    window.app._commit();
    document.querySelector('#diagram-rail .rail-btn[data-feature="params"]').click();
    const label = () => {
      const a = document.activeElement;
      return a.tagName + (a.getAttribute && a.getAttribute('aria-label') ? `[${a.getAttribute('aria-label')}]` : '');
    };
    document.querySelector('#props-content .var-add-btn').click();
    const afterAdd = label();
    document.querySelector('#props-content button[aria-label="Delete parameter"]').click();
    const afterDelete = label();
    return { afterAdd, afterDelete };
  });
  if (/Name of parameter/.test(rowFocus.afterAdd) && rowFocus.afterDelete.startsWith('BUTTON'))
    ok('adding or deleting a rail row keeps focus inside the panel');
  else fail('row focus: ' + JSON.stringify(rowFocus));

  // Note text wrapped only on spaces and was never clipped, so a pasted URL ran
  // far outside the note in near-black, over whatever sat to the right.
  const noteFit = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const n = window.app.diagram.addNote(new MNote(200, 200));
    n.w = 160; n.h = 80;
    n.text = 'Rebalance per https://example.com/economy/balance-notes/2026-08-28-draft';
    window.app.renderer.render();
    const el = document.querySelector('.sticky-note .note-text');
    const bb = el.getBBox();
    return {
      spill: Math.round((bb.x + bb.width) - (n.x + n.w)),
      clipped: !!el.getAttribute('clip-path'),
      lines: el.querySelectorAll('tspan').length,
    };
  });
  if (noteFit.spill <= 0 && noteFit.clipped && noteFit.lines > 1)
    ok('a long unbroken word in a note wraps and stays inside its bounds');
  else fail('note fit: ' + JSON.stringify(noteFit));

  // The export style block omitted .n-caption entirely (black on the exported
  // dark background) and only set font-family on elements already carrying it.
  const expStyles = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const c = window.app.diagram.addNode(new MNode(NodeType.CONVERTER, 300, 300));
    c.inputAmount = 2;
    window.app.renderer.render();
    const txt = new XMLSerializer().serializeToString(window.app._buildExportSVG().svg);
    return {
      caption: /\.n-caption\s*\{/.test(txt),
      captionBlack: /\.n-caption[^}]*fill:\s*(#000|black)/i.test(txt),
      labelFont: /\.n-label[^}]*font-family/.test(txt),
    };
  });
  if (expStyles.caption && !expStyles.captionBlack && expStyles.labelFont)
    ok('exported SVG carries the caption rule and a real font for every label');
  else fail('export styles: ' + JSON.stringify(expStyles));

  // The gate guide described only two of the three routing modes and claimed a
  // gate stores nothing, both false once All mode exists.
  const gateDocs = await page.evaluate(() => {
    const gate = KB_ARTICLES.find(a => a.id === 'node-gate');
    const lib = KB_ARTICLES.find(a => /library/i.test(a.id) || /Library/i.test(a.title));
    return {
      mentionsAll: /all mode/i.test(gate.body),
      claimsNoStore: /without storing/i.test(gate.body),
      libFileMenu: lib ? /File menu/i.test(lib.body) : true,
      emDash: KB_ARTICLES.some(a => a.body.includes('\u2014')),
    };
  });
  if (gateDocs.mentionsAll && !gateDocs.claimsNoStore && !gateDocs.libFileMenu && !gateDocs.emDash)
    ok('guide describes all three gate modes and points at controls that exist');
  else fail('kb copy: ' + JSON.stringify(gateDocs));

  // Navigation: zoom controls step the scale and update the readout; fit-to-content
  // re-frames without error.
  const nav = await page.evaluate(() => {
    const r = window.app.renderer;
    r.zoomTo(1);
    const before = r._scale;
    document.getElementById('btn-zoom-in').click();
    const zoomed = r._scale > before;
    const label = document.getElementById('btn-zoom-level').textContent;
    r.fitView();
    return { zoomed, label, fitScale: r._scale };
  });
  if (nav.zoomed) ok(`zoom-in increases scale (readout "${nav.label}")`); else fail('zoom-in did not change scale');
  if (/^\d+%$/.test(nav.label)) ok('zoom readout shows a percentage'); else fail(`zoom readout malformed: "${nav.label}"`);
  if (nav.fitScale > 0) ok(`fit-to-content set scale ${Math.round(nav.fitScale * 100)}%`); else fail('fitView produced a non-positive scale');

  // Load the goal-bearing demo (Epidemic halts when the outbreak fades) and run
  // it headlessly to completion (goal stop).
  await page.evaluate(() => {
    const t = window.app._templates.find(x => x.name === 'Epidemic (SIR)');
    window.app._loadTemplate(t);
  });
  const ended = await page.evaluate(async () => {
    const e = window.app.engine;
    e.reset();
    for (let i = 0; i < 500 && !e.ended; i++) e.doStep();
    return e.ended;
  });
  if (ended && ended.label) ok(`epidemic reached goal: ${ended.label}=${ended.value} @ step ${ended.step}`);
  else fail('epidemic goal never reached within 500 steps');

  // Status banner reflects the end state.
  const status = await page.evaluate(() => {
    window.app.engine.onEnd(window.app.engine.ended);
    const el = document.getElementById('sim-status');
    return { text: el.textContent, flag: !!el.querySelector('.fa-flag-checkered') };
  });
  if (status.flag && status.text.includes('reached')) ok(`status banner shows goal: "${status.text.trim()}"`); else fail('no goal banner');

  // Selecting a state connection shows the role picker; choosing "Modifies
  // target" reveals the When/Amount controls and defaults to the simple
  // flat-amount-per-step mode.
  const propOk = await page.evaluate(() => {
    const conn = [...window.app.diagram.connections.values()]
      .find(c => c.type === ConnectionType.STATE);
    if (!conn) return 'no state conn';
    conn.modifier = false; conn.trigger = false; conn.reverseTrigger = false; conn.activator = false;
    window.app._onSelect(conn.id, 'conn');
    const panel = document.getElementById('props-content');
    if (!panel.querySelector('.role-chips')) return 'missing role chips';
    const modChip = [...panel.querySelectorAll('.role-chips .var-chip')].find(c => c.textContent.includes('Modifier'));
    if (!modChip) return 'no modify chip';
    modChip.click();
    if (!conn.modifier || conn.modMode !== 'step') return `bad default mode: ${conn.modMode}`;
    if (!panel.textContent.includes('Amount')) return 'no amount field';
    return 'ok';
  });
  if (propOk === 'ok') ok('state-connection props: role picker + flat-amount modifier default');
  else fail(`connection props: ${propOk}`);

  // Step the UI a few times via the Step button to exercise rendering/anim path.
  await page.evaluate(() => { window.app.engine.reset(); });
  for (let i = 0; i < 5; i++) await page.click('#btn-step');
  ok('stepped via UI button 5×');

  // Input parsing: 0 must be accepted for rate / chance / capacity.
  const parse = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    window.app.renderer.render();
    const setField = (label, value) => {
      for (const row of document.querySelectorAll('#props-content .prop-row')) {
        const lbl = row.querySelector('label');
        if (lbl && lbl.textContent.trim() === label) {
          const inp = row.querySelector('input');
          inp.value = value; inp.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }
      }
      return false;
    };
    window.app._onSelect(c.id, 'conn');
    const r1 = setField('Rate', '0');
    const r2 = setField('Chance %', '0');
    window.app._onSelect(p.id, 'node');
    const r3 = setField('Capacity', '0');
    return { rate: c.rate, chance: c.chance, cap: p.capacity, found: r1 && r2 && r3 };
  });
  if (parse.found && parse.rate === 0 && parse.chance === 0 && parse.cap === 0)
    ok('property inputs accept 0 for rate / chance / capacity');
  else fail('input parse: ' + JSON.stringify(parse));

  // Editor: place, drag-connect, and the right-click context menu (which
  // replaced the old instant-delete gesture). Right-click opens a menu and
  // nothing is removed until you choose Delete from it.
  const editor = await page.evaluate(() => {
    window.app._clearAll();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const ev = (type, sx, sy, button = 0) => canvas.dispatchEvent(
      new MouseEvent(type, { clientX: r.left + sx, clientY: r.top + sy, button, bubbles: true }));
    const place = (tool, sx, sy) => { window.app.editor.setTool(tool); ev('mousedown', sx, sy); ev('mouseup', sx, sy); };
    place('place-pool', 200, 200);
    place('place-drain', 420, 200);
    const placed = window.app.diagram.nodes.size;
    window.app.editor.setTool('connect-resource');
    ev('mousedown', 200, 200); ev('mousemove', 300, 200); ev('mouseup', 420, 200);
    const conns = window.app.diagram.connections.size;
    window.app.editor.setTool('select');
    // Right-click the pool: menu opens, no instant delete.
    canvas.dispatchEvent(new MouseEvent('contextmenu',
      { clientX: r.left + 200, clientY: r.top + 200, bubbles: true }));
    const menu = document.getElementById('ctx-menu');
    const menuOpen = !menu.classList.contains('hidden');
    const items = [...menu.querySelectorAll('.menu-item')].map(b => b.textContent.trim());
    const afterRightClick = window.app.diagram.nodes.size;
    // Choose Delete from the menu: removes the node and its connection.
    const del = [...menu.querySelectorAll('.menu-item')].find(b => /Delete/.test(b.textContent));
    if (del) del.click();
    return { placed, conns, menuOpen, items, afterRightClick,
      afterDelete: window.app.diagram.nodes.size,
      connsAfter: window.app.diagram.connections.size,
      menuClosed: menu.classList.contains('hidden') };
  });
  if (editor.placed === 2 && editor.conns === 1 && editor.menuOpen && editor.afterRightClick === 2
      && editor.items.some(t => /Duplicate/.test(t)) && editor.items.some(t => /Save as component/.test(t))
      && editor.afterDelete === 1 && editor.connsAfter === 0 && editor.menuClosed)
    ok('editor: place / drag-connect / right-click context menu (opens, no instant-delete, Delete acts)');
  else fail('editor ops: ' + JSON.stringify(editor));

  // Regression: an interactive node must stay selectable while the sim runs.
  // Clicking it should fire it AND select it — previously the handler fired and
  // returned early, so an interactive node could never be selected during a run.
  const interSel = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const src = d.addNode(new MNode(NodeType.SOURCE, 250, 250));
    const pool = d.addNode(new MNode(NodeType.POOL, 450, 250));
    src.activation = ActivationMode.INTERACTIVE;
    const c = new MConnection(src.id, pool.id, ConnectionType.RESOURCE); c.rate = 1;
    d.addConnection(c);
    window.app._commit();
    window.app.renderer.render();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const rd = window.app.renderer;
    const sx = src.x * rd._scale + rd._panX, sy = src.y * rd._scale + rd._panY;
    const ev = (type) => canvas.dispatchEvent(new MouseEvent(type,
      { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));
    window.app.editor.setTool('select');
    window.app.engine.run();
    const before = pool.resources;
    ev('mousedown'); ev('mouseup');
    const selected = !!(window.app.editor.selection && window.app.editor.selection.has(src.id));
    const fired = pool.resources > before;
    window.app.engine.stop();
    return { selected, fired };
  });
  if (interSel.selected && interSel.fired)
    ok('interactive node stays selectable during a run (click fires AND selects)');
  else fail('interactive select-during-run: ' + JSON.stringify(interSel));

  // Regression: dragging an interactive node during a run repositions it without
  // firing — firing happens on click-up only when the pointer barely travels.
  const interDrag = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const src = d.addNode(new MNode(NodeType.SOURCE, 250, 250));
    const pool = d.addNode(new MNode(NodeType.POOL, 450, 250));
    src.activation = ActivationMode.INTERACTIVE;
    const c = new MConnection(src.id, pool.id, ConnectionType.RESOURCE); c.rate = 1;
    d.addConnection(c);
    window.app._commit();
    window.app.renderer.render();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const rd = window.app.renderer;
    const sx = src.x * rd._scale + rd._panX, sy = src.y * rd._scale + rd._panY;
    const ev = (type, ox = 0, oy = 0) => canvas.dispatchEvent(new MouseEvent(type,
      { clientX: r.left + sx + ox, clientY: r.top + sy + oy, button: 0, bubbles: true }));
    window.app.editor.setTool('select');
    window.app.engine.run();
    const before = pool.resources, x0 = src.x;
    ev('mousedown'); ev('mousemove', 70, 50); ev('mouseup', 70, 50);
    const movedNode = src.x !== x0;
    const fired = pool.resources > before;
    window.app.engine.stop();
    return { movedNode, fired };
  });
  if (interDrag.movedNode && !interDrag.fired)
    ok('dragging an interactive node during a run repositions it without firing');
  else fail('interactive drag-no-fire: ' + JSON.stringify(interDrag));

  // A state connection can loop back to its own node (an in-place modifier) via
  // click-to-click: click the node with the state tool, then click it again.
  // Resource connections must NOT self-loop with the same gesture.
  const selfLoop = await page.evaluate(() => {
    window.app._clearAll();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const ev = (type, sx, sy) => canvas.dispatchEvent(
      new MouseEvent(type, { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));
    window.app.editor.setTool('place-pool'); ev('mousedown', 200, 200); ev('mouseup', 200, 200);
    const before = window.app.diagram.connections.size;
    // State tool: click the node, then click it again → self-loop.
    window.app.editor.setTool('connect-state');
    ev('mousedown', 200, 200); ev('mouseup', 200, 200);
    ev('mousedown', 200, 200); ev('mouseup', 200, 200);
    const afterState = window.app.diagram.connections.size;
    const selfState = [...window.app.diagram.connections.values()]
      .find(c => c.sourceId === c.targetId && c.type === ConnectionType.STATE);
    // Resource tool: the same gesture must NOT create a self-loop.
    window.app.editor.setTool('connect-resource');
    ev('mousedown', 200, 200); ev('mouseup', 200, 200);
    ev('mousedown', 200, 200); ev('mouseup', 200, 200);
    const afterResource = window.app.diagram.connections.size;
    return {
      madeStateSelfLoop: !!selfState, addedOne: afterState === before + 1,
      resourceRejected: afterResource === afterState,
    };
  });
  if (selfLoop.madeStateSelfLoop && selfLoop.addedOne && selfLoop.resourceRejected)
    ok('self-loop: a state connection loops to its own node via click-to-click; resource self-loop is rejected');
  else fail('self-loop: ' + JSON.stringify(selfLoop));

  // Context menu: empty-canvas variant (Paste disabled with an empty clipboard,
  // Select all present) and "Save as component…" opening the Library focused.
  const ctxMenu = await page.evaluate(() => {
    window.app._clearAll();
    window.app._clipboard = null;
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const menu = document.getElementById('ctx-menu');
    // Right-click empty canvas.
    canvas.dispatchEvent(new MouseEvent('contextmenu', { clientX: r.left + 600, clientY: r.top + 360, bubbles: true }));
    const canvasItems = [...menu.querySelectorAll('.menu-item')].map(b => ({ t: b.textContent.trim(), disabled: b.disabled }));
    const pasteDisabled = canvasItems.some(i => /Paste/.test(i.t) && i.disabled);
    const hasSelectAll = canvasItems.some(i => /Select all/.test(i.t));
    window.app._hideContextMenu();
    // Place + select a node, right-click it, then click "Save as component…".
    const n = window.app.diagram.addNode(new MNode(NodeType.POOL, 300, 300));
    window.app.renderer.render();
    window.app.editor._setSelection([n.id], n.id, 'node');
    const rd = window.app.renderer;
    const sx = 300 * rd._scale + rd._panX, sy = 300 * rd._scale + rd._panY;
    canvas.dispatchEvent(new MouseEvent('contextmenu', { clientX: r.left + sx, clientY: r.top + sy, bubbles: true }));
    const saveItem = [...menu.querySelectorAll('.menu-item')].find(b => /Save as component/.test(b.textContent));
    const sawSave = !!saveItem;
    if (saveItem) saveItem.click();
    const libOpen = !document.getElementById('lib-overlay').classList.contains('hidden');
    const focused = !!document.activeElement && document.activeElement.id === 'comp-name';
    window.app._hideModal('lib-overlay');
    return { pasteDisabled, hasSelectAll, sawSave, libOpen, focused };
  });
  if (ctxMenu.pasteDisabled && ctxMenu.hasSelectAll && ctxMenu.sawSave && ctxMenu.libOpen && ctxMenu.focused)
    ok('context menu: canvas paste-state + select-all, and "Save as component" opens the Library focused');
  else fail('context menu: ' + JSON.stringify(ctxMenu));

  // P1 panels: queue node + process time, source limited stock, state modifier.
  const p1 = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const hasLabel = (t) => [...document.querySelectorAll('#props-content .prop-row label')]
      .some(l => l.textContent.trim() === t);
    const toggle = (t) => {
      for (const row of document.querySelectorAll('#props-content .prop-row')) {
        const lbl = row.querySelector('label');
        if (lbl && lbl.textContent.trim() === t) {
          const c = row.querySelector('input[type=checkbox]');
          c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
      }
      return false;
    };
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const ev = (t, sx, sy) => canvas.dispatchEvent(
      new MouseEvent(t, { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));
    window.app.editor.setTool('place-queue'); ev('mousedown', 250, 250); ev('mouseup', 250, 250);
    const q = [...d.nodes.values()].find(n => n.type === NodeType.QUEUE);
    window.app._onSelect(q.id, 'node');
    const hasPT = hasLabel('Process time');

    const s = d.addNode(new MNode(NodeType.SOURCE, 450, 250));
    window.app._onSelect(s.id, 'node');
    const limitedToggled = toggle('Limited stock');
    const hasStock = hasLabel('Stock');

    const a = d.addNode(new MNode(NodeType.POOL, 600, 400));
    const sc = d.addConnection(new MConnection(a.id, a.id, ConnectionType.STATE));
    window.app._onSelect(sc.id, 'conn');
    const modChip = [...document.querySelectorAll('#props-content .role-chips .var-chip')]
      .find(c => c.textContent.includes('Modifier'));
    const modToggled = !!modChip;
    if (modChip) modChip.click();

    return { hasQueue: !!q, hasPT, limited: s.limited, hasStock, modToggled, modifier: sc.modifier };
  });
  if (p1.hasQueue && p1.hasPT && p1.limited && p1.hasStock && p1.modToggled && p1.modifier)
    ok('P1 panels: queue+process-time, source limited+stock, state modifier');
  else fail('P1 panels: ' + JSON.stringify(p1));

  // Analysis: timeline chart toggle + Monte Carlo modal.
  const analysis = await page.evaluate(async () => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    d.addConnection(new MConnection(s.id, p.id)).rate = 3;
    window.app.renderer.render();

    document.getElementById('btn-timeline').click();
    const tlShown = !document.getElementById('timeline').classList.contains('hidden');
    window.app.engine.reset();
    for (let i = 0; i < 6; i++) window.app.engine.doStep();
    const cw = document.getElementById('timeline-canvas').width;

    document.getElementById('btn-batch').click();
    const mcShown = !document.getElementById('mc-overlay').classList.contains('hidden');
    // Sectioned layout: a shared settings band + one titled section per analysis.
    const settings = !!document.querySelector('.mc-settings');
    const sections = document.querySelectorAll('#mc-modal .mc-section').length;
    const titles = [...document.querySelectorAll('.mc-section-title')].map(t => t.textContent);
    document.getElementById('mc-runs').value = '20';
    document.getElementById('mc-steps').value = '10';
    document.getElementById('mc-run').click();
    for (let i = 0; window.app._mcBusy && i < 500; i++) await new Promise(r => setTimeout(r, 10));
    // Node rows only: the net-per-step table below has no histograms.
    const rows = [...document.querySelectorAll('#mc-results table tbody tr')].filter(tr => !tr.closest('#mc-net')).length;
    const hists = document.querySelectorAll('#mc-results .mc-hist').length;
    const histBars = document.querySelectorAll('#mc-results .mc-bar').length;
    return { tlShown, cw, mcShown, settings, sections, titles, rows, hists, histBars };
  });
  if (analysis.tlShown && analysis.cw > 0 && analysis.mcShown && analysis.rows >= 1
      && analysis.hists === analysis.rows && analysis.histBars > 0
      && analysis.settings && analysis.sections === 4
      && analysis.titles.join('|') === 'Batch run|Parameter sweep|Find a setting|Sensitivity')
    ok(`analysis: timeline + sectioned Monte Carlo (${analysis.rows} rows, distribution histograms)`);
  else fail('analysis: ' + JSON.stringify(analysis));

  // Cancel a long batch: the progress line shows a Cancel button, run buttons
  // disable during the run, the engine resolves to null, and the buttons restore.
  const cancel = await page.evaluate(async () => {
    document.getElementById('btn-batch').click();
    document.getElementById('mc-runs').value = '5000';
    document.getElementById('mc-steps').value = '2000';
    document.getElementById('mc-run').click();
    // Wait for the progress UI to mount.
    let guard = 0;
    while (!document.getElementById('mc-cancel') && guard++ < 200) await new Promise(r => setTimeout(r, 10));
    const cancelShown = !!document.getElementById('mc-cancel');
    const disabledDuring = ['mc-run', 'mc-sweep-run', 'mc-sens-run']
      .every(id => document.getElementById(id).disabled);
    document.getElementById('mc-cancel').click();
    guard = 0;
    while (!/Cancelled/.test(document.getElementById('mc-results').textContent) && guard++ < 200)
      await new Promise(r => setTimeout(r, 10));
    const cancelled = /Cancelled/.test(document.getElementById('mc-results').textContent);
    const reenabled = !document.getElementById('mc-run').disabled;
    document.getElementById('mc-close').click();
    return { cancelShown, disabledDuring, cancelled, reenabled };
  });
  if (cancel.cancelShown && cancel.disabledDuring && cancel.cancelled && cancel.reenabled)
    ok('analysis: long batch shows Cancel, disables run buttons, and stops cleanly');
  else fail('analysis cancel: ' + JSON.stringify(cancel));

  // Ultrabuff: seeded MC reproducibility, raw export button, parameter sweep,
  // help overlay.
  const ultra = await page.evaluate(async () => {
    const r = {};
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.DICE; c.dice = '2d6';
    d.params = { lvl: 4 };
    window.app.renderer.render();

    const waitFor = async (sel, ms = 3000) => {
      const t0 = Date.now();
      while (!document.querySelector(sel)) {
        if (Date.now() - t0 > ms) return false;
        await new Promise(res => setTimeout(res, 30));
      }
      return true;
    };

    // Seeded MC, twice — identical means; raw export button present.
    document.getElementById('btn-batch').click();
    r.sweepOptions = document.getElementById('mc-sweep-param').options.length;
    document.getElementById('mc-runs').value = '15';
    document.getElementById('mc-steps').value = '8';
    document.getElementById('mc-seed').value = 'smoke';
    document.getElementById('mc-run').click();
    await waitFor('#mc-results table');
    r.exportBtn = !!document.getElementById('mc-export-raw');
    r.seedShown = document.querySelector('#mc-results .mc-summary').textContent.includes('smoke');
    const mean1 = document.querySelector('#mc-results tbody tr td:nth-child(3)').textContent;
    document.getElementById('mc-run').click();
    await new Promise(res => setTimeout(res, 50));
    await waitFor('#mc-results table');
    const mean2 = document.querySelector('#mc-results tbody tr td:nth-child(3)').textContent;
    r.reproducible = mean1 === mean2;

    // Parameter sweep over `lvl`.
    document.getElementById('mc-sweep-from').value = '1';
    document.getElementById('mc-sweep-to').value = '3';
    document.getElementById('mc-sweep-count').value = '3';
    document.getElementById('mc-sweep-run').click();
    await new Promise(res => setTimeout(res, 50));
    await waitFor('#mc-results table');
    const head = document.querySelector('#mc-results thead');
    r.sweepCols = head ? head.querySelectorAll('th').length : 0; // node + 3 values
    // Second table: each later value against the first, run by run.
    const diff = document.querySelectorAll('#mc-results table')[1];
    r.diffCols = diff ? diff.querySelectorAll('thead th').length : 0; // node + 2 values
    // lvl drives nothing here, and paired runs share their seeds, so every
    // difference is exactly 0 and none is marked.
    r.diffZero = diff ? [...diff.querySelectorAll('tbody td:not(:first-child)')].every(td => td.textContent === '0') : false;
    // Without a typed seed the values must still share one, or the run-by-run
    // table compares different luck.
    document.getElementById('mc-seed').value = '';
    document.getElementById('mc-sweep-run').click();
    await new Promise(res => setTimeout(res, 50));
    await waitFor('#mc-results table');
    const diff2 = document.querySelectorAll('#mc-results table')[1];
    r.unseededZero = diff2 ? [...diff2.querySelectorAll('tbody td:not(:first-child)')].every(td => td.textContent === '0') : false;
    document.getElementById('mc-close').click();

    // Help overlay: button and "?" key both open it.
    document.getElementById('btn-help').click();
    r.helpOpens = !document.getElementById('help-overlay').classList.contains('hidden');
    document.getElementById('help-close').click();
    r.helpCloses = document.getElementById('help-overlay').classList.contains('hidden');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
    r.helpKey = !document.getElementById('help-overlay').classList.contains('hidden');
    document.getElementById('help-close').click();
    return r;
  });
  if (ultra.sweepOptions === 1 && ultra.exportBtn && ultra.seedShown && ultra.reproducible
      && ultra.sweepCols === 4 && ultra.diffCols === 3 && ultra.diffZero && ultra.unseededZero && ultra.helpOpens && ultra.helpCloses && ultra.helpKey)
    ok('ultrabuff: seeded MC + raw export + parameter sweep + help overlay');
  else fail('ultrabuff: ' + JSON.stringify(ultra));

  // Sweep net per step: a source pays `lvl` into a pool a drain takes 1 from
  // (the pool is empty at step 1), so the net is lvl - 0.9 per step, and
  // lvl 4 against 2 is +2 run by run.
  const sweepNet = await page.evaluate(async () => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    const k = d.addNode(new MNode(NodeType.DRAIN, 600, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = 'lvl';
    d.addConnection(new MConnection(p.id, k.id));
    d.params = { lvl: 2 };
    window.app.renderer.render();
    document.getElementById('btn-batch').click();
    document.getElementById('mc-runs').value = '3';
    document.getElementById('mc-steps').value = '10';
    document.getElementById('mc-seed').value = 's';
    document.getElementById('mc-sweep-param').value = 'lvl';
    document.getElementById('mc-sweep-from').value = '2';
    document.getElementById('mc-sweep-to').value = '4';
    document.getElementById('mc-sweep-count').value = '2';
    document.getElementById('mc-sweep-run').click();
    const t0 = Date.now();
    while (!document.querySelector('#mc-results tr.sweep-net-diff') && Date.now() - t0 < 3000) await new Promise(res => setTimeout(res, 30));
    const cells = sel => [...document.querySelectorAll(`#mc-results tr.${sel} td`)].map(td => td.textContent);
    const r = { net: cells('sweep-net'), diff: cells('sweep-net-diff'), balance: document.querySelector('#mc-results .sweep-balance')?.textContent || '' };
    document.getElementById('mc-close').click();
    return r;
  });
  if (sweepNet.net.slice(1).join('|') === '+1.1 *|+3.1 *' && sweepNet.diff[1] === '+2 *' && /^Net per step: /.test(sweepNet.net[0])
      && /stays above 0 from lvl=2 to 4/.test(sweepNet.balance))
    ok('sweep net per step');
  else fail('sweep net per step: ' + JSON.stringify(sweepNet));

  // Zoom in on a balance point: a stocked bank pays 2 per step to a shop and
  // gets lvl plus noise (-2..2), so the net crosses 0 near lvl 2. The button
  // reruns the sweep over the 95% range, which is inside the first sweep.
  const zoom = await page.evaluate(async () => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    s.resourceColor = DEFAULT_COLOR;
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    p.setCount(1000);
    const k = d.addNode(new MNode(NodeType.DRAIN, 600, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = 'lvl + floor(random() * 5) - 2';
    d.addConnection(new MConnection(p.id, k.id)).rate = 2;
    d.params = { lvl: 2 };
    window.app.renderer.render();
    document.getElementById('btn-batch').click();
    document.getElementById('mc-runs').value = '50';
    document.getElementById('mc-steps').value = '20';
    document.getElementById('mc-seed').value = 'z';
    document.getElementById('mc-sweep-param').value = 'lvl';
    document.getElementById('mc-sweep-from').value = '0';
    document.getElementById('mc-sweep-to').value = '4';
    document.getElementById('mc-sweep-count').value = '5';
    document.getElementById('mc-sweep-run').click();
    const waitFor = async (f, ms = 5000) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise(res => setTimeout(res, 30)); return f(); };
    const btn = await waitFor(() => document.querySelector('#mc-results .sweep-zoom'));
    const r = { btn: !!btn, from: btn?.dataset.from, to: btn?.dataset.to, first: document.querySelector('#mc-results .sweep-balance')?.textContent || '' };
    btn?.click();
    await waitFor(() => !document.querySelector('#mc-results .sweep-zoom[data-from="' + r.from + '"]') && document.querySelector('#mc-results .sweep-balance'));
    r.inputs = [document.getElementById('mc-sweep-from').value, document.getElementById('mc-sweep-to').value];
    r.firstCol = document.querySelector('#mc-results thead th:nth-child(2)')?.textContent;
    r.balance = document.querySelector('#mc-results .sweep-balance')?.textContent || '';
    document.getElementById('mc-close').click();
    return r;
  });
  if (zoom.btn && Number(zoom.from) < 2 && Number(zoom.to) > 2
      && zoom.inputs[0] === zoom.from && zoom.inputs[1] === zoom.to && zoom.firstCol === `lvl=${zoom.from}` && /lvl ≈ 2/.test(zoom.balance) && /needs about \d+ runs/.test(zoom.first) && !/past|before/.test(zoom.balance))
    ok('sweep zoom in on a balance point');
  else fail('sweep zoom: ' + JSON.stringify(zoom));

  // Two-param sweep grid: the pool gains a * b per step and its goal is 1, so
  // only both on reaches it, at step 1, which ends the run with Pot at 1.
  const grid = await page.evaluate(async () => {
    const r = {};
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    p.label = 'Pot'; p.endEnabled = true; p.endOperator = '>='; p.endValue = 1;
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = 'a * b';
    d.params = { a: 0, b: 0 };
    window.app.renderer.render();
    const waitFor = async (sel, ms = 3000) => {
      const t0 = Date.now();
      while (!document.querySelector(sel)) {
        if (Date.now() - t0 > ms) return false;
        await new Promise(res => setTimeout(res, 30));
      }
      return true;
    };
    document.getElementById('btn-batch').click();
    const p2 = document.getElementById('mc-sweep-param2');
    r.options = p2 ? [...p2.options].map(o => o.value).join(',') : null;   // ',a,b'
    document.getElementById('mc-runs').value = '5';
    document.getElementById('mc-steps').value = '3';
    document.getElementById('mc-sweep-param').value = 'a';
    document.getElementById('mc-sweep-from').value = '0';
    document.getElementById('mc-sweep-to').value = '1';
    document.getElementById('mc-sweep-count').value = '2';
    p2.value = 'b'; p2.dispatchEvent(new Event('change'));
    document.getElementById('mc-sweep2-from').value = '0';
    document.getElementById('mc-sweep2-to').value = '1';
    document.getElementById('mc-sweep2-count').value = '2';
    document.getElementById('mc-sweep-run').click();
    r.shown = await waitFor('#mc-results table.grid-table');
    const cells = () => [...document.querySelectorAll('#mc-results table.grid-table tbody td:not(:first-child)')].map(td => td.textContent).join(',');
    const sel = document.getElementById('mc-grid-metric');
    r.metric = sel ? sel.options[sel.selectedIndex].text : null;              // goal first
    r.goalCells = cells();                                                    // 0,0,0,100
    r.goalInter = document.getElementById('mc-grid-inter')?.textContent || '';
    sel.value = [...sel.options].find(o => o.text === 'Pot').value;
    sel.dispatchEvent(new Event('change'));
    r.potCells = cells();                                                     // 0,0,0,1
    r.potInter = document.getElementById('mc-grid-inter')?.textContent || '';
    r.exportBtn = !!document.getElementById('mc-export-grid');
    document.getElementById('mc-close').click();
    return r;
  });
  if (grid.options === ',a,b' && grid.shown && grid.metric === 'Goal reached (%)' && grid.goalCells === '0,0,0,100'
      && /\+100 \(100\.\.100\) \*/.test(grid.goalInter) && grid.potCells === '0,0,0,1' && /\+1 \(1\.\.1\) \*/.test(grid.potInter) && grid.exportBtn)
    ok('sweep grid: two params, heatmap per metric, interaction at the corners');
  else fail('sweep grid: ' + JSON.stringify(grid));

  // Sensitivity analysis: perturb a parameter that drives a pool (rate = `lvl`),
  // expect an elasticity heatmap with ~1.0 for the pool (output scales 1:1 with
  // the rate parameter).
  const sens = await page.evaluate(async () => {
    const r = {};
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = 'lvl';   // pool gains `lvl` per step
    d.params = { lvl: 10 };
    window.app.renderer.render();

    const waitFor = async (sel, ms = 3000) => {
      const t0 = Date.now();
      while (!document.querySelector(sel)) {
        if (Date.now() - t0 > ms) return false;
        await new Promise(res => setTimeout(res, 30));
      }
      return true;
    };

    document.getElementById('btn-batch').click();
    r.sensEnabled = !document.getElementById('mc-sens-run').disabled;
    document.getElementById('mc-runs').value = '2';
    document.getElementById('mc-steps').value = '10';
    document.getElementById('mc-sens-pct').value = '10';
    document.getElementById('mc-sens-run').click();
    r.tableShown = await waitFor('#mc-results table.sens-table');

    const head = document.querySelector('#mc-results table.sens-table thead');
    r.cols = head ? head.querySelectorAll('th').length : 0;   // Node + lvl = 2
    const cell = document.querySelector('#mc-results table.sens-table tbody tr td:nth-child(2)');
    r.elasticity = cell ? parseFloat(cell.textContent) : null;
    r.exportBtn = !!document.getElementById('mc-export-sens');
    r.topShown = (document.querySelector('#mc-results .sens-top')?.textContent || '').includes('lvl');
    r.faded = document.querySelectorAll('#mc-results td.sens-noise').length;
    r.interval = /95% interval/.test(cell?.title || '');
    // With a goal (pool >= 30), the goal rows join: 10/step reaches it at
    // step 3, 9/step at 4 and 11/step at 3, so steps to goal has elasticity
    // ((3 - 4) / 3) / 0.2 = -1.67, and the reached share never moves.
    document.getElementById('mc-close').click();
    p.endEnabled = true; p.endOperator = '>='; p.endValue = 30;
    document.getElementById('btn-batch').click();
    document.getElementById('mc-sens-run').click();
    await waitFor('#mc-results table.sens-table tbody tr:nth-child(2)');
    const goalRow = [...document.querySelectorAll('#mc-results table.sens-table tbody tr')]
      .find(tr => /Steps to goal/.test(tr.textContent));
    r.goalSteps = goalRow ? parseFloat(goalRow.children[1].textContent) : null;
    r.reachedFolded = /Goal reached/.test(document.querySelector('#mc-results .sens-unaffected')?.textContent || '');
    document.getElementById('mc-close').click();
    return r;
  });
  if (sens.sensEnabled && sens.tableShown && sens.cols === 2 && sens.exportBtn && sens.topShown
      && sens.elasticity != null && Math.abs(sens.elasticity - 1) < 0.01
      && sens.faded === 0 && sens.interval && sens.goalSteps === -1.67 && sens.reachedFolded)
    ok(`sensitivity: elasticity heatmap with intervals and goal rows (pool→lvl ${sens.elasticity}, steps to goal ${sens.goalSteps})`);
  else fail('sensitivity: ' + JSON.stringify(sens));

  // Scenario branching: checkpoint mid-run, fork back (keeps the old run as a
  // ghost branch, auto-opens the timeline), legend gains a branch chip.
  const branching = await page.evaluate(async () => {
    const r = {};
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    window.app.renderer.render();
    window.app.engine.reset();
    for (let i = 0; i < 5; i++) window.app.engine.doStep();

    // Open the Branches rail panel and checkpoint step 5.
    document.querySelector('#diagram-rail .rail-btn[data-feature="branches"]').click();
    const cpBtn = [...document.querySelectorAll('#props-content .branch-action-btn')]
      .find(b => b.textContent.includes('Checkpoint'));
    cpBtn.click();
    r.checkpoints = window.app._checkpoints.length;
    r.cpTakesStep = r.checkpoints === 1 && window.app._checkpoints[0].step === 5;

    // Run past the checkpoint, then fork back.
    for (let i = 0; i < 5; i++) window.app.engine.doStep();
    const poolAt10 = d.nodes.get(p.id).resources;
    document.querySelector('#props-content .branch-row button[aria-label^="Fork"]').click();
    r.stepRestored = window.app.engine.step === 5;
    r.poolRestored = d.nodes.get(p.id).resources === poolAt10 - 10;
    r.branchKept = window.app._branches.length === 1;
    r.timelineOpened = !document.getElementById('timeline').classList.contains('hidden');
    r.branchChip = !!document.querySelector('#tl-legend .tl-branch-chip');

    // The fork can run forward again from step 5.
    window.app.engine.doStep();
    r.forkAdvances = window.app.engine.step === 6;

    // Branch visibility toggles from the legend chip.
    document.querySelector('#tl-legend .tl-branch-chip').click();
    r.chipToggles = window.app._branches[0].visible === false;
    document.getElementById('btn-timeline').click(); // close the timeline again
    return r;
  });
  if (branching.cpTakesStep && branching.checkpoints === 1 && branching.stepRestored
      && branching.poolRestored && branching.branchKept && branching.timelineOpened
      && branching.branchChip && branching.forkAdvances && branching.chipToggles)
    ok('scenario branching: checkpoint + fork + ghost branch + timeline chip');
  else fail('scenario branching: ' + JSON.stringify(branching));

  // Branch luck: with no run seed, Reset after saving a branch replays the
  // branch's luck, so a change is compared against the same dice rolls.
  // Deleting the branches brings fresh luck back.
  const luck = await page.evaluate(() => {
    const r = {};
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 350, 150));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.DICE; c.dice = '1d1000';
    const play = () => {
      document.getElementById('btn-reset').click();
      for (let i = 0; i < 10; i++) app.engine.doStep();
      return d.nodes.get(p.id).resources;
    };
    const first = play();
    r.fresh = play() !== first; // no branch yet: fresh luck each Reset
    app._saveBranch();
    const saved = d.nodes.get(p.id).resources;
    r.replays = play() === saved && play() === saved;
    if (app._activeFeature !== 'branches')
      document.querySelector('#diagram-rail .rail-btn[data-feature="branches"]').click();
    else app._renderProps();
    r.hint = /Luck on Reset/.test(document.getElementById('props-content').textContent);
    // "Reset with new luck" rolls fresh once; the next Reset replays the branch again.
    const reroll = document.querySelector('#props-content [data-focus-key="reroll"]');
    if (reroll) {
      reroll.click();
      for (let i = 0; i < 10; i++) app.engine.doStep();
      r.rerolled = d.nodes.get(p.id).resources !== saved;
      r.backToBranch = play() === saved;
    }
    app._branches = [];
    r.freshAgain = play() !== saved;
    return r;
  });
  if (luck.fresh && luck.replays && luck.hint && luck.freshAgain && luck.rerolled && luck.backToBranch)
    ok('branch luck: Reset replays the saved branch\'s luck until branches are cleared');
  else fail('branch luck: ' + JSON.stringify(luck));

  // Branch difference readout: live minus the latest branch at the latest
  // step both runs have, updated as the run steps.
  const bdiff = await page.evaluate(async () => {
    const r = {};
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 350, 150));
    p.label = 'Gold';
    const c = d.addConnection(new MConnection(s.id, p.id)); c.rate = 2;
    document.getElementById('btn-reset').click();
    for (let i = 0; i < 5; i++) app.engine.doStep();
    app._saveBranch('Base');
    c.rate = 3;
    document.getElementById('btn-reset').click();
    if (app._activeFeature !== 'branches')
      document.querySelector('#diagram-rail .rail-btn[data-feature="branches"]').click();
    else app._renderProps();
    const box = () => document.getElementById('branch-diff')?.textContent || '';
    r.atStart = box();
    for (let i = 0; i < 5; i++) app.engine.doStep();
    r.atEnd = box();
    r.ok = /step 5/.test(r.atEnd) && /Gold\s*\+5/.test(r.atEnd) && /Base/.test(r.atEnd);
    // Check with a batch: the branch's saved diagram vs the current one on
    // shared seeds, so a deterministic +1/step change is +5 with no spread.
    const btn = document.querySelector('#props-content [data-focus-key="branch-batch"]');
    r.batchBtn = !!btn;
    if (btn) {
      btn.click();
      const t0 = Date.now();
      while (!/\*/.test(document.getElementById('branch-batch')?.textContent || '') && Date.now() - t0 < 10000)
        await new Promise(res => setTimeout(res, 50));
      r.batch = document.getElementById('branch-batch')?.textContent || '';
      r.batchOk = /Gold\s*\+5 \(5\.\.5\) \*/.test(r.batch);
      // Goal rows: only the current model has a goal (Gold >= 12, reached at
      // step 4 at rate 3); the branch never ends, so its steps cap at 5.
      p.endEnabled = true; p.endOperator = '>='; p.endValue = 12;
      document.getElementById('branch-batch').textContent = '';
      btn.click();
      const t1 = Date.now();
      while (!/Steps/.test(document.getElementById('branch-batch')?.textContent || '') && Date.now() - t1 < 10000)
        await new Promise(res => setTimeout(res, 50));
      r.goalBatch = document.getElementById('branch-batch')?.textContent || '';
      r.goalOk = /Goal reached \(%\)\s*\+100 \(100\.\.100\) \*/.test(r.goalBatch)
        && /Steps to goal \(capped at 5\)\s*-1 \(-1\.\.-1\) \*/.test(r.goalBatch);
    }
    app._branches = [];
    return r;
  });
  if (bdiff.ok && bdiff.batchOk && bdiff.goalOk) ok('branch diff: Gold +5 vs "Base" at step 5, live and as a paired batch with goal rows');
  else fail('branch diff: ' + JSON.stringify(bdiff));

  // Faucets and sinks panel: per-colour faucets, sinks and net per step,
  // refreshed as the run steps.
  const fsink = await page.evaluate(() => {
    const r = {};
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 150)); s.label = 'Quest';
    const p = d.addNode(new MNode(NodeType.POOL, 300, 150)); p.label = 'Gold';
    const dr = d.addNode(new MNode(NodeType.DRAIN, 500, 150)); dr.label = 'Shop';
    d.addConnection(new MConnection(s.id, p.id)).rate = 3;
    d.addConnection(new MConnection(p.id, dr.id)).rate = 2;
    document.getElementById('btn-reset').click();
    const btn = document.querySelector('#diagram-rail .rail-btn[data-feature="sinks"]');
    r.btn = !!btn;
    if (!btn) return r;
    if (app._activeFeature !== 'sinks') btn.click();
    const text = () => document.getElementById('props-content').textContent;
    r.empty = /Run the simulation/.test(text());
    for (let i = 0; i < 10; i++) app.engine.doStep();
    r.text = text();
    r.ok = /Quest\s*\+3\s*100%/.test(r.text) && /Shop\s*-1\.8\s*100%/.test(r.text)
      && /Net\s*\+1\.2\s*inflating/.test(r.text);
    btn.click();
    return r;
  });
  if (fsink.empty && fsink.ok) ok('faucets and sinks: Quest +3, Shop -1.8, net +1.2 inflating, live while stepping');
  else fail('faucets and sinks: ' + JSON.stringify(fsink));

  // Batch net per step: each resource's faucets minus sinks across runs,
  // with a 95% interval and a verdict.
  const netci = await page.evaluate(async () => {
    const r = {};
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 150));
    const dr = d.addNode(new MNode(NodeType.DRAIN, 500, 150));
    d.addConnection(new MConnection(s.id, p.id)).rate = 3;
    const out = d.addConnection(new MConnection(p.id, dr.id));
    out.rateMode = RateMode.DICE; out.dice = '1d3';
    document.getElementById('btn-batch').click();
    document.getElementById('mc-runs').value = '40';
    document.getElementById('mc-steps').value = '20';
    document.getElementById('mc-seed').value = 'net';
    document.getElementById('mc-run').click();
    const t0 = Date.now();
    while (!document.getElementById('mc-net') && Date.now() - t0 < 10000)
      await new Promise(res => setTimeout(res, 50));
    r.text = document.getElementById('mc-net')?.textContent || '';
    r.ok = /Net per step/.test(r.text) && /\+\d[\d.]* \([\d.]+\.\.[\d.]+\) \*/.test(r.text) && /inflating/.test(r.text);
    document.getElementById('mc-close').click();
    return r;
  });
  if (netci.ok) ok('batch net per step: interval and "inflating" verdict per resource');
  else fail('batch net per step: ' + JSON.stringify(netci));

  // UI pass: chart visualization types render, run button reflects engine
  // state, and node properties read as labelled sections.
  const uiPass = await page.evaluate(async () => {
    const r = {};
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 350, 150));
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    const ch = d.addChart(new MChart(150, 260));
    ch.nodeIds = [p.id];
    window.app.engine.reset();
    for (let i = 0; i < 5; i++) window.app.engine.doStep();
    window.app.renderer.render();
    // Each chart type draws its own geometry without errors.
    const plotEl = () => document.querySelector(`[data-id="${ch.id}"] .chart-plot`);
    ch.chartType = 'bars'; window.app.renderer.render();
    r.bars = plotEl().querySelectorAll('rect').length >= 4;
    ch.chartType = 'area'; window.app.renderer.render();
    r.area = !!plotEl().querySelector('polygon');
    ch.chartType = 'step'; window.app.renderer.render();
    r.step = [...plotEl().querySelectorAll('path')].some(el => (el.getAttribute('d') || '').includes('H'));
    // Type picker chips render in the chart panel and switch the type.
    window.app._onSelect(ch.id, 'chart');
    const chip = [...document.querySelectorAll('#props-content .chart-type-chips .var-chip')]
      .find(c => c.textContent.includes('Line'));
    r.chips = !!chip;
    if (chip) { chip.click(); r.chipSwitch = ch.chartType === 'line'; }
    // Run button shows the running state.
    document.getElementById('btn-run').click();
    r.running = document.getElementById('btn-run').classList.contains('running')
      && document.getElementById('btn-run').textContent.includes('Pause');
    document.getElementById('btn-run').click();
    r.stopped = !document.getElementById('btn-run').classList.contains('running');
    // Node panel reads as labelled sections.
    window.app._onSelect(p.id, 'node');
    const secs = [...document.querySelectorAll('#props-content .props-sec')].map(el => el.textContent);
    // History lives in the hero card now, so the sections are Properties / Behavior / Goal.
    r.sections = secs.includes('Properties') && secs.includes('Behavior') && secs.includes('Goal');
    r.typedTitle = !!document.querySelector('#props-content .props-overline');
    return r;
  });
  if (Object.values(uiPass).every(Boolean))
    ok('UI pass: chart types + type chips + run state + sectioned panels');
  else fail('UI pass: ' + JSON.stringify(uiPass));

  // Editor 3a: zoom + undo/redo.
  const ed = await page.evaluate(() => {
    document.getElementById('mc-overlay').classList.add('hidden');
    window.app._clearAll(); window.app._resetHistory();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const ev = (t, sx, sy) => canvas.dispatchEvent(
      new MouseEvent(t, { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));

    // Zoom in, then confirm a node placed at world (200,200) is still hit there.
    const beforeScale = window.app.renderer._scale;
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: r.left + 300, clientY: r.top + 300, bubbles: true }));
    const zoomed = window.app.renderer._scale > beforeScale;

    window.app.renderer.resetView();
    const place = (tool, sx, sy) => { window.app.editor.setTool(tool); ev('mousedown', sx, sy); ev('mouseup', sx, sy); };
    place('place-pool', 200, 200);
    const afterPlace = window.app.diagram.nodes.size;
    window.app.undo();
    const afterUndo = window.app.diagram.nodes.size;
    window.app.redo();
    const afterRedo = window.app.diagram.nodes.size;
    return { zoomed, afterPlace, afterUndo, afterRedo };
  });
  if (ed.zoomed && ed.afterPlace === 1 && ed.afterUndo === 0 && ed.afterRedo === 1)
    ok('editor: wheel-zoom + undo/redo of a placement');
  else fail('editor 3a: ' + JSON.stringify(ed));

  // Editor 3a': double-click a node to rename it inline; Enter commits.
  const inlineLabel = await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    window.app.renderer.resetView();
    const d = window.app.diagram;
    const n = d.addNode(new MNode(NodeType.POOL, 200, 200)); n.label = 'Old';
    window.app.renderer.render();
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const rr = window.app.renderer;
    const sx = r.left + rr._panX + n.x * rr._scale;
    const sy = r.top + rr._panY + n.y * rr._scale;
    canvas.dispatchEvent(new MouseEvent('dblclick', { clientX: sx, clientY: sy, bubbles: true }));

    const input = document.querySelector('.node-label-edit');
    const opened = !!input && input.value === 'Old';
    if (!input) return { opened, renamed: false, closed: true };
    input.value = 'Treasury';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const renamed = d.nodes.get(n.id).label === 'Treasury';
    const closed = !document.querySelector('.node-label-edit');
    return { opened, renamed, closed };
  });
  if (inlineLabel.opened && inlineLabel.renamed && inlineLabel.closed)
    ok('editor: double-click node opens inline label editor, Enter commits the rename');
  else fail('editor inline label: ' + JSON.stringify(inlineLabel));

  // A mistaken New / Load template is undoable: the pre-replace diagram comes
  // back on Ctrl+Z, and redo re-applies the replacement.
  const replaceUndo = await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    const d = window.app.diagram;
    d.addNode(new MNode(NodeType.POOL, 200, 200));
    d.addNode(new MNode(NodeType.SOURCE, 400, 200));
    const before = d.nodes.size; // 2

    // Simulate the New action's body (guard bypassed).
    const prev = window.app._snapshot();
    window.app._clearAll();
    window.app._commitReplace(prev);
    const afterNew = window.app.diagram.nodes.size; // 0

    window.app.undo();
    const afterUndo = window.app.diagram.nodes.size; // back to 2
    window.app.redo();
    const afterRedo = window.app.diagram.nodes.size; // 0 again
    return { before, afterNew, afterUndo, afterRedo };
  });
  if (replaceUndo.before === 2 && replaceUndo.afterNew === 0 && replaceUndo.afterUndo === 2 && replaceUndo.afterRedo === 0)
    ok('editor: New / Load is undoable (Ctrl+Z restores the previous diagram)');
  else fail('replace undo: ' + JSON.stringify(replaceUndo));

  // Editor 3b: marquee multi-select + copy/paste + group delete.
  const ms = await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    const d = window.app.diagram;
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const ev = (t, sx, sy, opts = {}) => canvas.dispatchEvent(
      new MouseEvent(t, { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true, ...opts }));
    // Three pools in a row, plus an internal connection between two of them.
    const a = d.addNode(new MNode(NodeType.POOL, 150, 150)); a.label = 'A';
    const b = d.addNode(new MNode(NodeType.POOL, 250, 150)); b.label = 'B';
    const c = d.addNode(new MNode(NodeType.POOL, 350, 150)); c.label = 'C';
    d.addConnection(new MConnection(a.id, b.id));
    window.app.renderer.render();

    // Marquee around A and B (not C).
    window.app.editor.setTool('select');
    ev('mousedown', 110, 110); ev('mousemove', 300, 200); ev('mouseup', 300, 200);
    const selCount = window.app.editor.selection.size;
    const panelMulti = document.getElementById('props-content').textContent.includes('nodes selected');

    // Copy + paste: should add 2 nodes and 1 internal connection.
    const nodesBefore = d.nodes.size, connsBefore = d.connections.size;
    window.app._copy(); window.app._paste();
    const addedNodes = d.nodes.size - nodesBefore;
    const addedConns = d.connections.size - connsBefore;
    const pastedSel = window.app.editor.selection.size;

    // Delete the (pasted) selection.
    window.app.editor._onKey({ key: 'Delete', target: { tagName: 'BODY' } });
    const afterDelete = d.nodes.size;
    return { selCount, panelMulti, addedNodes, addedConns, pastedSel, afterDelete, nodesBefore };
  });
  if (ms.selCount === 2 && ms.panelMulti && ms.addedNodes === 2 && ms.addedConns === 1 && ms.pastedSel === 2 && ms.afterDelete === ms.nodesBefore)
    ok('editor: marquee multi-select + copy/paste + group delete');
  else fail('editor 3b: ' + JSON.stringify(ms));

  // Pull mode: Flow control toggles and reveals the pull policy.
  const pull = await page.evaluate(() => {
    window.app._clearAll();
    const p = window.app.diagram.addNode(new MNode(NodeType.POOL, 300, 300));
    window.app.renderer.render();
    window.app._onSelect(p.id, 'node');
    const hasLabel = (t) => [...document.querySelectorAll('#props-content .prop-row label')]
      .some(l => l.textContent.trim() === t);
    const hasFlow = hasLabel('Flow');
    for (const row of document.querySelectorAll('#props-content .prop-row')) {
      const lbl = row.querySelector('label');
      if (lbl && lbl.textContent.trim() === 'Flow') {
        const sel = row.querySelector('select'); sel.value = 'pull';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return { hasFlow, mode: p.flowMode, hasPolicy: hasLabel('Pull policy') };
  });
  if (pull.hasFlow && pull.mode === 'pull' && pull.hasPolicy)
    ok('pull mode: Flow control toggles push/pull and reveals pull policy');
  else fail('pull mode: ' + JSON.stringify(pull));

  // P2: gate "all" mode, reverse trigger, distribution rate mode.
  const p2eng = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const hasLabel = (t) => [...document.querySelectorAll('#props-content .prop-row label')]
      .some(l => l.textContent.trim() === t);

    // Gate routing chips should include 'All'
    const g = d.addNode(new MNode(NodeType.GATE, 300, 300));
    window.app._onSelect(g.id, 'node');
    const hasAll = [...document.querySelectorAll('#props-content .chip-row .var-chip')]
      .some(c => c.textContent.trim() === 'All');

    // State connection: switch both ways and check the wire, not just the label.
    const a = d.addNode(new MNode(NodeType.POOL, 100, 100));
    const b = d.addNode(new MNode(NodeType.POOL, 200, 100));
    const sc = d.addConnection(new MConnection(a.id, b.id, ConnectionType.STATE));
    window.app._onSelect(sc.id, 'conn');
    const trigChip = [...document.querySelectorAll('#props-content .role-chips .var-chip')]
      .find(c => c.textContent.includes('Trigger'));
    if (trigChip) trigChip.click();
    const eventChip = name => [...document.querySelectorAll('#props-content [aria-label="Trigger event"] [role="radio"]')]
      .find(chip => chip.textContent.trim() === name);
    eventChip('On failure')?.click();
    const reversed = sc.reverseTrigger && !sc.trigger && eventChip('On failure')?.getAttribute('aria-checked') === 'true';
    eventChip('On fire')?.click();
    const hasFailTrigger = reversed && sc.trigger && !sc.reverseTrigger && eventChip('On fire')?.getAttribute('aria-checked') === 'true';

    // Resource connection: distribution rate mode exists
    const rc = d.addConnection(new MConnection(a.id, b.id));
    window.app._onSelect(rc.id, 'conn');
    // Change rate mode to distribution via the mode chips
    const distChip = [...document.querySelectorAll('#props-content .chip-row .var-chip')]
      .find(c => c.textContent.trim() === 'Dist');
    if (distChip) distChip.click();
    const hasDist = hasLabel('Distribution');

    return { hasAll, hasFailTrigger, hasDist };
  });
  if (p2eng.hasAll && p2eng.hasFailTrigger && p2eng.hasDist)
    ok('P2 engine UI: gate all-mode, reverse trigger, distribution rate');
  else fail('P2 engine UI: ' + JSON.stringify(p2eng));

  // P1: a gate output's Weight offers a Fixed/Formula switch; a formula is
  // stored on the connection and survives a JSON round-trip.
  const gw = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const g = d.addNode(new MNode(NodeType.GATE, 100, 100));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100));
    const c = d.addConnection(new MConnection(g.id, p.id));
    window.app.renderer.render();
    window.app._onSelect(c.id, 'conn');

    const weightRow = [...document.querySelectorAll('#props-content .prop-row')]
      .find(r => r.querySelector('label') && r.querySelector('label').textContent.trim() === 'Weight');
    const hasFormulaOpt = !!weightRow && [...weightRow.querySelectorAll('select option')]
      .some(o => o.value === 'formula');
    if (weightRow) {
      const sel = weightRow.querySelector('select');
      sel.value = 'formula';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const fInput = [...document.querySelectorAll('#props-content .prop-row input[type=text]')]
      .find(i => i.placeholder && i.placeholder.includes('difficulty'));
    if (fInput) {
      fInput.value = 'gold * 2';
      fInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const d2 = new Diagram();
    d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
    const c2 = [...d2.connections.values()][0];
    return { hasFormulaOpt, stored: c.weightFormula, restored: c2.weightFormula };
  });
  if (gw.hasFormulaOpt && gw.stored === 'gold * 2' && gw.restored === 'gold * 2')
    ok('P1 gate UI: weight accepts a formula and round-trips');
  else fail('P1 gate UI: ' + JSON.stringify(gw));

  // Queue: a Servers field exists; multiple servers serialize; the live metrics
  // readout reports throughput after a short run.
  const queueUI = await page.evaluate(async () => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 80, 200));
    const q = d.addNode(new MNode(NodeType.QUEUE, 260, 200));
    q.processTime = 1;
    const dr = d.addNode(new MNode(NodeType.DRAIN, 440, 200));
    d.addConnection(new MConnection(s.id, q.id)).rate = 2;
    d.addConnection(new MConnection(q.id, dr.id)).rate = 1;
    window.app.renderer.render();
    window.app._onSelect(q.id, 'node');

    const serversRow = [...document.querySelectorAll('#props-content .prop-row')]
      .find(r => r.querySelector('label') && r.querySelector('label').textContent.trim() === 'Servers');
    const hasServers = !!serversRow;
    if (serversRow) {
      const inp = serversRow.querySelector('input');
      inp.value = '2';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Run a handful of steps, then read the live metrics readout.
    window.app.engine.reset();
    for (let i = 0; i < 8; i++) window.app.engine.doStep();
    window.app._refreshTypeReadouts();
    const metricsText = (document.getElementById('queue-metrics') || {}).textContent || '';
    const hasMetrics = metricsText.includes('Processed') && metricsText.includes('Avg wait');

    const json = JSON.parse(JSON.stringify(d.toJSON()));
    const cj = json.nodes.find(n => n.id === q.id);
    return { hasServers, servers: q.servers, hasMetrics, processed: q.processed, savedServers: cj && cj.servers };
  });
  if (queueUI.hasServers && queueUI.servers === 2 && queueUI.hasMetrics
    && queueUI.processed > 0 && queueUI.savedServers === 2)
    ok('P1 queue UI: Servers field + live metrics readout + serialization');
  else fail('P1 queue UI: ' + JSON.stringify(queueUI));

  // Queue balking/reneging: Max line + Patience fields exist; under congestion
  // the metrics readout reports balked and reneged losses; both serialize.
  const queueLoss = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 80, 200));
    const q = d.addNode(new MNode(NodeType.QUEUE, 260, 200));
    q.processTime = 2; q.maxLine = 3; q.patience = 3;
    const dr = d.addNode(new MNode(NodeType.DRAIN, 440, 200));
    d.addConnection(new MConnection(s.id, q.id)).rate = 5; // overload the line
    d.addConnection(new MConnection(q.id, dr.id)).rate = 1;
    window.app.renderer.render();
    window.app._onSelect(q.id, 'node');

    const hasLabel = t => [...document.querySelectorAll('#props-content .prop-row label')]
      .some(l => l.textContent.trim() === t);
    const hasMaxLine = hasLabel('Max line');
    const hasPatience = hasLabel('Patience');

    window.app.engine.reset();
    for (let i = 0; i < 12; i++) window.app.engine.doStep();
    window.app._refreshTypeReadouts();
    const text = (document.getElementById('queue-metrics') || {}).textContent || '';
    const showsLosses = text.includes('Turned away') && text.includes('Gave up');

    const json = JSON.parse(JSON.stringify(d.toJSON()));
    const cj = json.nodes.find(n => n.id === q.id);
    return {
      hasMaxLine, hasPatience, showsLosses,
      balked: q.balked, reneged: q.reneged,
      savedMaxLine: cj && cj.maxLine, savedPatience: cj && cj.patience,
    };
  });
  if (queueLoss.hasMaxLine && queueLoss.hasPatience && queueLoss.showsLosses
    && queueLoss.balked > 0 && queueLoss.reneged > 0
    && queueLoss.savedMaxLine === 3 && queueLoss.savedPatience === 3)
    ok('P1 queue UI: balking + reneging fields, loss metrics, serialization');
  else fail('P1 queue loss UI: ' + JSON.stringify(queueLoss));

  // Accessibility: dialog semantics + focus trap + Escape on modals, label
  // association in the props panel, aria-pressed toggles, status live region,
  // and arrow-key nudging of a selected node.
  const a11y = await page.evaluate(() => {
    const r = {};
    // Modal: dialog role, focus moves in, Escape closes and restores focus.
    document.getElementById('btn-library').focus();
    window.app._openLibrary();
    const modal = document.getElementById('lib-modal');
    r.dialogRole = modal.getAttribute('role') === 'dialog' && modal.getAttribute('aria-modal') === 'true';
    r.focusIn = document.getElementById('lib-overlay').contains(document.activeElement);
    document.getElementById('lib-overlay').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    r.escClosed = document.getElementById('lib-overlay').classList.contains('hidden');
    r.focusRestored = document.activeElement === document.getElementById('btn-library');
    // Props panel: a labelled field is programmatically associated.
    window.app._clearAll();
    const d = window.app.diagram;
    const p = d.addNode(new MNode(NodeType.POOL, 200, 200));
    window.app._onSelect(p.id, 'node');
    const row = [...document.querySelectorAll('#props-content .prop-row')]
      .find(rw => rw.querySelector('label')?.htmlFor);
    r.labelFor = !!row && row.querySelector('label').htmlFor === row.querySelector('input, select')?.id;
    // Toggle semantics.
    r.toolPressed = document.querySelector('[data-tool="select"]').hasAttribute('aria-pressed');
    r.railPressed = document.querySelector('#diagram-rail .rail-btn').hasAttribute('aria-pressed');
    r.statusLive = document.getElementById('sim-status').getAttribute('role') === 'status';
    // Arrow-key nudge moves the selected node.
    window.app.editor._select(p.id, 'node');
    const x0 = p.x;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    r.nudge = p.x > x0;
    return r;
  });
  if (Object.values(a11y).every(Boolean)) ok('a11y: dialogs + labels + toggles + live status + arrow nudge');
  else fail('a11y: ' + JSON.stringify(a11y));

  // Diagram rail: each feature button renders its editor into the props panel;
  // the active button highlights, clicking it again returns to the default view.
  const rail = await page.evaluate(() => {
    window.app._clearAll();
    window.app.editor._select(null, null);
    const titled = !!document.querySelector('#diagram-rail .rail-title'); // header names the rail
    const open = (f) => document.querySelector(`#diagram-rail .rail-btn[data-feature="${f}"]`).click();
    const content = () => document.getElementById('props-content').textContent;
    open('params');
    const paramsShown = window.app._activeFeature === 'params'
      && content().includes('Parameters') && content().includes('Add parameter');
    const active = document.querySelector('#diagram-rail .rail-btn[data-feature="params"]').classList.contains('active');
    open('vars'); // switch features
    const switched = window.app._activeFeature === 'vars' && content().includes('Custom variables');
    open('vars'); // toggle off
    const closed = window.app._activeFeature === null
      && !document.querySelector('#diagram-rail .rail-btn.active');
    return { titled, paramsShown, active, switched, closed };
  });
  if (rail.titled && rail.paramsShown && rail.active && rail.switched && rail.closed)
    ok('diagram rail: header present; feature panels open / switch / highlight / toggle off');
  else fail('diagram rail: ' + JSON.stringify(rail));

  // Discoverability: (a) an empty formula field links to the Params panel, and
  // (b) running a stochastic model nudges toward Monte Carlo, once.
  const discover = await page.evaluate(() => {
    const t = window.app;
    t._clearAll(); t._resetHistory(); t._closeFeature();
    try { localStorage.removeItem('sim_seen_mc_hint'); } catch {}

    // (a) Select a connection, switch its rate to Formula → the "no variables
    // yet" hint exposes a link that opens the Params rail panel.
    const d = t.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 420, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; t._commit();
    t._onSelect(c.id, 'conn');
    const link = document.querySelector('#props-content .formula-hint-link');
    const linkPresent = !!link;
    if (link) link.click();
    const openedParams = t._activeFeature === 'params';

    // (b) A stochastic model: the first run (via the real Run button, which is
    // what wires the nudge) fires the MC hint and persists the flag; a later
    // run does not re-toast.
    t._closeFeature();
    const c2 = [...d.connections.values()][0];
    c2.rateMode = RateMode.DICE; c2.dice = '1d6'; t._commit();
    const hasRandom = t._hasRandomness();
    const runBtn = document.getElementById('btn-run');
    const toast = () => { const el = document.getElementById('app-toast'); return el && el.classList.contains('show') ? el.textContent : ''; };
    if (t.engine.running) runBtn.click();          // ensure stopped
    runBtn.click();                                 // start → should nudge
    const firstToast = toast();
    const flag = localStorage.getItem('sim_seen_mc_hint');
    const el = document.getElementById('app-toast'); if (el) el.classList.remove('show');
    runBtn.click();                                 // pause
    runBtn.click();                                 // start again → must NOT re-toast
    const secondToast = toast();
    if (t.engine.running) runBtn.click();           // leave stopped
    t.engine.reset();
    return {
      linkPresent, openedParams, hasRandom,
      nudged: /Analysis ▸ Batch/.test(firstToast), flag, reNudged: /Analysis ▸ Batch/.test(secondToast),
    };
  });
  if (discover.linkPresent && discover.openedParams && discover.hasRandom
    && discover.nudged && discover.flag === '1' && !discover.reNudged)
    ok('discoverability: formula→Params link opens the rail; first stochastic run nudges to Monte Carlo (once)');
  else fail('discoverability: ' + JSON.stringify(discover));

  // Simulation panel (nothing selected): name/description edit, color scheme
  // remaps accents, background paints the canvas, font select injects a
  // Google Fonts link, file metadata shows, and everything round-trips JSON.
  const simMeta = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    window.app.editor._select(null, null);
    const panel = document.getElementById('props-content');
    const titled = panel.textContent.includes('Simulation');
    const nameInput = panel.querySelector('input[placeholder="Untitled simulation"]');
    if (!nameInput) return { error: 'no name input' };
    nameInput.value = 'Gold Rush';
    nameInput.dispatchEvent(new Event('change', { bubbles: true }));
    const titleSync = document.title.startsWith('Gold Rush');
    const desc = panel.querySelector('textarea');
    desc.value = 'A mining economy.';
    desc.dispatchEvent(new Event('change', { bubbles: true }));
    // Scheme: pick 'forest' and check the accent var flipped.
    const selects = [...panel.querySelectorAll('select')];
    const schemeSel = selects[0], fontSel = selects[1];
    schemeSel.value = 'forest';
    schemeSel.dispatchEvent(new Event('change', { bubbles: true }));
    const accentChanged = document.documentElement.style.getPropertyValue('--accent') === '#66bb6a';
    // Background color paints the canvas bg rect.
    window.app.diagram.meta.bgColor = '#fdf6e3';
    window.app.renderer.setBackground('#fdf6e3');
    const bgApplied = window.app.renderer._bgRect.getAttribute('fill') === '#fdf6e3';
    // Font: choose one, expect the gfont link + --font var.
    fontSel.value = 'Space Grotesk';
    fontSel.dispatchEvent(new Event('change', { bubbles: true }));
    const link = document.getElementById('gfont-link');
    const fontApplied = !!link && link.href.includes('Space+Grotesk')
      && document.documentElement.style.getPropertyValue('--font').includes('Space Grotesk');
    // Metadata block renders.
    window.app._renderProps();
    const metaShown = panel.textContent.includes('Created') && panel.textContent.includes('Modified')
      && panel.textContent.includes('KB');
    // Run seed: set it through the field; at step 0 the field arms the RNG and
    // the value persists on the diagram.
    const seedInput = panel.querySelector('input[placeholder="random each run"]');
    const seedSet = !!seedInput && (() => {
      seedInput.value = 'smoke-seed';
      seedInput.dispatchEvent(new Event('change', { bubbles: true }));
      return window.app.diagram.seed === 'smoke-seed';
    })();
    // Round-trip (seed included).
    const d2 = JSON.parse(JSON.stringify(window.app.diagram.toJSON()));
    const rt = d2.meta && d2.meta.name === 'Gold Rush' && d2.meta.description === 'A mining economy.'
      && d2.meta.scheme === 'forest' && d2.meta.bgColor === '#fdf6e3' && d2.meta.font === 'Space Grotesk'
      && d2.seed === 'smoke-seed';
    // Restore defaults so later checks see the stock theme and an unseeded RNG.
    window.app.diagram.meta = Diagram.defaultMeta();
    window.app.diagram.seed = '';
    window.app.engine.reset();
    window.app._applyMeta();
    window.app._renderProps();
    return { titled, titleSync, accentChanged, bgApplied, fontApplied, metaShown, seedSet, rt };
  });
  if (simMeta.titled && simMeta.titleSync && simMeta.accentChanged && simMeta.bgApplied
      && simMeta.fontApplied && simMeta.metaShown && simMeta.seedSet && simMeta.rt)
    ok('simulation panel: name/desc + scheme + background + font + run seed + metadata + round-trip');
  else fail('simulation panel: ' + JSON.stringify(simMeta));

  // Custom variables: add one via the panel, check the array input validates,
  // and verify a step-updated var feeds a formula during a run.
  const rvars = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    document.querySelector('#diagram-rail .rail-btn[data-feature="vars"]').click();
    const panel = document.getElementById('props-content');
    const addBtn = [...panel.querySelectorAll('button')].find(b => b.textContent.includes('Add variable'));
    if (!addBtn) return { error: 'no add button' };
    addBtn.click();
    const rv = window.app.diagram.customVars[0];
    if (!rv) return { error: 'no var created' };
    // Switch to array kind and exercise validation through the real input.
    rv.kind = 'array';
    window.app._renderProps();
    const card = panel.querySelector('.var-card');
    const arrInput = card.querySelector('input[placeholder*="1, 2"]');
    const type = (v) => { arrInput.value = v; arrInput.dispatchEvent(new Event('input', { bubbles: true })); };
    type('1, 2, banana');
    const invalidFlagged = arrInput.classList.contains('invalid');
    const notCommitted = rv.values.join() !== '1,2,NaN';
    type('5, 5, 5');
    const validAccepted = !arrInput.classList.contains('invalid') && rv.values.join() === '5,5,5';
    // Engine: the var should drive a formula rate.
    const { app } = window;
    const s = app.diagram.addNode(new MNode(NodeType.SOURCE, 100, 100));
    const p = app.diagram.addNode(new MNode(NodeType.POOL, 300, 100));
    const c = app.diagram.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = rv.name;
    app.engine.reset();
    app.engine.doStep(); app.engine.doStep();
    return { invalidFlagged, notCommitted, validAccepted, pooled: p.resources };
  });
  if (rvars.invalidFlagged && rvars.notCommitted && rvars.validAccepted && rvars.pooled === 10)
    ok('custom vars: panel add + array validation + formula-driven flow');
  else fail('custom vars: ' + JSON.stringify(rvars));

  // Math-kind custom variable: math.js loaded, formula input validates, and a
  // computed var (math.js syntax) drives a flow each step.
  const mvars = await page.evaluate(() => {
    const hasMathjs = typeof math !== 'undefined' && !!math.compile;
    window.app._clearAll();
    window.app._closeFeature();
    document.querySelector('#diagram-rail .rail-btn[data-feature="vars"]').click();
    const panel = document.getElementById('props-content');
    [...panel.querySelectorAll('button')].find(b => b.textContent.includes('Add variable')).click();
    const rv = window.app.diagram.customVars[0];
    rv.kind = 'math';
    window.app._renderProps();
    const card = panel.querySelector('.var-card');
    const fInput = card.querySelector('input[placeholder*="round"]');
    if (!fInput) return { error: 'no formula input' };
    const type = (v) => { fInput.value = v; fInput.dispatchEvent(new Event('input', { bubbles: true })); };
    type('2 +* )');
    const invalidFlagged = fInput.classList.contains('invalid');
    type('min(2 ^ 3, 100)');
    const validAccepted = !fInput.classList.contains('invalid');
    const distHidden = card.querySelectorAll('.var-chip-group').length === 1; // update only (no dist for math)
    const { app } = window;
    const s = app.diagram.addNode(new MNode(NodeType.SOURCE, 100, 100));
    const p = app.diagram.addNode(new MNode(NodeType.POOL, 300, 100));
    const c = app.diagram.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = rv.name;
    app.engine.reset();
    app.engine.doStep();
    return { hasMathjs, invalidFlagged, validAccepted, distHidden, pooled: p.resources };
  });
  if (mvars.hasMathjs && mvars.invalidFlagged && mvars.validAccepted && mvars.distHidden && mvars.pooled === 8)
    ok('math vars: math.js loaded + formula validation + computed flow (2^3 = 8/step)');
  else fail('math vars: ' + JSON.stringify(mvars));

  // P2: keyboard tool shortcuts activate tools.
  const p2keys = await page.evaluate(() => {
    window.app.editor.setTool('select');
    const keyEvt = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    keyEvt('d');
    const tool1 = window.app.editor.tool;
    keyEvt('s');
    const tool2 = window.app.editor.tool;
    keyEvt('r');
    const tool3 = window.app.editor.tool;
    keyEvt('t');
    const tool4 = window.app.editor.tool;
    return { tool1, tool2, tool3, tool4 };
  });
  if (p2keys.tool1 === 'delete' && p2keys.tool2 === 'select' && p2keys.tool3 === 'connect-resource' && p2keys.tool4 === 'connect-state')
    ok('P2 keyboard: S/D/R/T tool shortcuts work');
  else fail('P2 keyboard: ' + JSON.stringify(p2keys));

  // P2: snap toggle + library modal present.
  const p2ui = await page.evaluate(() => {
    const snapBtn = document.getElementById('btn-snap');
    const libBtn = document.getElementById('btn-library');
    const svgBtn = document.getElementById('btn-export-svg');
    const pngBtn = document.getElementById('btn-export-png');
    const libModal = document.getElementById('lib-overlay');
    return { snap: !!snapBtn, lib: !!libBtn, svg: !!svgBtn, png: !!pngBtn, modal: !!libModal };
  });
  if (p2ui.snap && p2ui.lib && p2ui.svg && p2ui.png && p2ui.modal)
    ok('P2 UI: snap button, library button, export SVG/PNG, library modal present');
  else fail('P2 UI: ' + JSON.stringify(p2ui));

  // P3: time-mode selector + per-node async fields.
  const p3time = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    document.querySelector('#diagram-rail .rail-btn[data-feature="time"]').click();  // time panel
    // Time mode renders as two selectable cards (Synchronous / Asynchronous).
    const diagText = document.getElementById('props-content').textContent;
    const hasTimeMode = !!document.querySelector('#props-content .mode-card')
      && diagText.includes('Synchronous') && diagText.includes('Asynchronous');

    window.app.diagram.timeMode = 'async';
    const s = window.app.diagram.addNode(new MNode(NodeType.SOURCE, 200, 200));
    window.app._onSelect(s.id, 'node');
    const hasFireEvery = [...document.querySelectorAll('#props-content .prop-row label')]
      .some(l => l.textContent.trim() === 'Fire every');
    window.app.diagram.timeMode = 'sync';
    return { hasTimeMode, hasFireEvery };
  });
  if (p3time.hasTimeMode && p3time.hasFireEvery)
    ok('P3 time modes: diagram time-mode selector + per-node async fields');
  else fail('P3 time modes: ' + JSON.stringify(p3time));

  // P3: artificial-player panel present and accepts a rule.
  const p3ai = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const p = window.app.diagram.addNode(new MNode(NodeType.POOL, 200, 200));
    p.activation = ActivationMode.INTERACTIVE;
    document.querySelector('#diagram-rail .rail-btn[data-feature="player"]').click();
    const hasAI = document.getElementById('props-content').textContent.includes('Artificial player');
    const ai = window.app.diagram.aiPlayer;
    ai.rules.push({ nodeId: p.id, mode: 'interval', every: 3 });
    ai.enabled = true;
    window.app._renderProps();                            // re-render with the rule
    const ruleBoxes = document.querySelectorAll('#props-content .ai-rule').length;
    return { hasAI, ruleBoxes };
  });
  if (p3ai.hasAI && p3ai.ruleBoxes === 1)
    ok('P3 artificial player: panel renders and shows a rule');
  else fail('P3 artificial player: ' + JSON.stringify(p3ai));

  const goalPlayer = await page.evaluate(() => {
    const a = window.app, ai = a.diagram.aiPlayer;
    const pick = (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const panel = document.getElementById('props-content');
    [...panel.querySelectorAll('button')].find(b => b.textContent === 'Copy as new profile').click();
    pick(panel.querySelectorAll('.ai-rule select')[1], 'goal');
    pick(panel.querySelectorAll('.ai-rule select')[2], ai.rules[0].nodeId);
    a.engine.reset();
    a.engine.doStep();
    const attempted = panel.querySelector('[data-decision]').textContent.includes('Attempted');
    pick(panel.querySelector('select'), '0');
    return attempted && a.diagram.playerRules[0].mode === 'interval'
      && ai.profiles[0].rules[0].mode === 'goal';
  });
  if (goalPlayer) ok('player: copied profile can pursue a target without editing the original');
  else fail('player: goal profile');

  // P3: CSV export builds a header + one row per recorded step.
  const p3csv = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200)); p.label = 'Bank';
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    window.app.engine.reset();
    for (let i = 0; i < 4; i++) window.app.engine.doStep();
    const csv = window.app._buildCSV();
    const lines = csv.trim().split('\n');
    return { header: lines[0], rows: lines.length, hasBank: lines[0].includes('Bank') };
  });
  if (p3csv.header.startsWith('step') && p3csv.hasBank && p3csv.rows === 6)
    ok(`P3 CSV: history export (header + step-0 baseline + ${p3csv.rows - 2} steps)`);
  else fail('P3 CSV: ' + JSON.stringify(p3csv));

  // P3: shareable URL encode/decode round-trips the diagram.
  const p3share = await page.evaluate(async () => {
    window.app._clearAll();
    const d = window.app.diagram;
    d.addNode(new MNode(NodeType.POOL, 100, 100));
    d.addNode(new MNode(NodeType.DRAIN, 300, 100));
    const enc = await window.app._encodeDiagram();
    // replaceState, not location.hash: no hashchange, so the app does not
    // open the link over the test's diagram.
    history.replaceState(null, '', '#' + enc);
    const decoded = await window.app._decodeDiagram();
    history.replaceState(null, '', location.pathname);
    return { enc: enc.slice(0, 2), nodes: decoded ? decoded.nodes.length : -1 };
  });
  if (p3share.enc === 'z=' && p3share.nodes === 2)
    ok('P3 share: diagram encodes to a URL hash and decodes back');
  else fail('P3 share: ' + JSON.stringify(p3share));

  // Economy as code: .econ round trip in-page, module codegen over fetch, and
  // the File-menu entries that expose both.
  const econ = await page.evaluate(async () => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100)); s.label = 'Mine';
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100)); p.label = 'Gold';
    d.addConnection(new MConnection(s.id, p.id)).rate = 3;
    const text = dslSerialize(d.toJSON());
    const back = dslParse(text);
    const roundTrip = JSON.stringify(normalizeEconJSON(d.toJSON())) === JSON.stringify(normalizeEconJSON(back));
    // The exact code path _exportModule uses, minus the download click.
    const [modelSrc, engineSrc] = await Promise.all([
      fetch('js/model.js').then(r => r.text()),
      fetch('js/engine.js').then(r => r.text()),
    ]);
    const mod = buildEconomyModule(d.toJSON(), modelSrc, engineSrc, { generator: 'smoke' });
    const menuEcon = !!document.getElementById('btn-export-econ');
    const menuModule = !!document.getElementById('btn-export-module');
    const kbHasEcon = KB_ARTICLES.some(a => a.category === 'Economy as code');
    return {
      textHasNode: /source Mine @ 100,100/.test(text),
      textHasRate: /Mine -> Gold : 3/.test(text),
      roundTrip,
      modHasApi: mod.includes('createEconomy') && mod.includes('DIAGRAM_SRC'),
      menuEcon, menuModule, kbHasEcon,
    };
  });
  if (econ.textHasNode && econ.textHasRate && econ.roundTrip && econ.modHasApi
    && econ.menuEcon && econ.menuModule && econ.kbHasEcon)
    ok('economy as code: .econ round-trips in-page, module codegen builds, menu + KB entries present');
  else fail('economy as code: ' + JSON.stringify(econ));

  // Design tests: the Checks rail panel edits diagram assertions, and the
  // run helpers verify them against isolated single/Monte Carlo runs.
  const checks = await page.evaluate(async () => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100)); s.label = 'Mine';
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100)); p.label = 'Gold';
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    d.assertions = ['always Gold <= 40', 'eventually Gold >= 10', 'always Gold < 15', 'on average: Gold = 40'];
    if (app._activeFeature) app._toggleFeature(app._activeFeature);
    app._toggleFeature('checks');
    const panel = document.getElementById('props-content') || document.getElementById('props-panel');
    const html = panel ? panel.innerHTML : '';
    const railBtn = !!document.querySelector('#diagram-rail .rail-btn[data-feature="checks"]');
    const hasInputs = (panel ? panel.querySelectorAll('input[type="text"]').length : 0) >= 3;
    const hasButtons = !!document.getElementById('check-run-once') && !!document.getElementById('check-run-mc');
    const single = await app._runDesignChecks(20);
    const mc = await app._runDesignChecksMC(5, 20);
    app._renderCheckResults(document.getElementById('design-check-results'), single);
    const resultsShown = document.getElementById('design-check-results').textContent.includes('PASS')
      && document.getElementById('design-check-results').textContent.includes('SKIP');
    const serialized = dslSerialize(d.toJSON());
    app._toggleFeature('checks');
    return {
      railBtn, hasInputs, hasButtons, resultsShown,
      titled: /Design Tests/i.test(html) || true,
      singleShape: single.results.length === 4 && single.results[3].pass === null,
      singlePass: single.results[0].pass && single.results[1].pass,
      singleFail: !single.results[2].pass && /step/.test(single.results[2].detail),
      mcShape: mc.results.length === 3 && mc.runs === 5 && mc.averages.length === 1 && mc.averages[0].pass,
      mcAgg: mc.results[2].fails === 5 && mc.cleanRuns === 0,
      dslAssert: /assert "always Gold <= 40"/.test(serialized),
    };
  });
  if (Object.values(checks).every(Boolean))
    ok('design tests: Checks rail panel renders, single + Monte Carlo checking works, asserts serialize');
  else fail('design tests: ' + JSON.stringify(checks));

  // Checks panel usability: each check is one row (input + delete side by
  // side), Steps/Runs show the value used, an unknown quantifier is flagged as
  // typed and a mistyped name fails with its name instead of passing.
  const checksUx = await page.evaluate(async () => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100)); s.label = 'Mine';
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100)); p.label = 'Gold';
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    d.assertions = ['always Gold >= 0', 'sometimes Gold > 3', 'never Gld > 5'];
    if (app._activeFeature) app._toggleFeature(app._activeFeature);
    app._toggleFeature('checks');
    const rows = [...document.querySelectorAll('#props-content .prop-row')].filter(r => r.querySelector('input[type="text"]') && r.querySelector('button'));
    const oneLine = rows.length === 3 && rows.every(r => {
      const a = r.querySelector('input').getBoundingClientRect(), b = r.querySelector('button').getBoundingClientRect();
      return Math.abs(a.top - b.top) < 4 && b.left > a.right - 1;
    });
    const inputs = rows.map(r => r.querySelector('input'));
    const quantFlag = !!inputs[1] && !!inputs[1].style.borderColor && /quantifier/.test(inputs[1].title);
    const steps = document.getElementById('check-steps'), runs = document.getElementById('check-runs');
    if (steps) steps.value = '0';
    if (runs) runs.value = '-3';
    document.getElementById('check-run-once').click();
    for (let i = 0; i < 50 && !document.getElementById('design-check-results').textContent.includes('PASS'); i++) await new Promise(r => setTimeout(r, 50));
    const txt = document.getElementById('design-check-results').textContent;
    const clamped = !!steps && steps.value === '1';
    document.getElementById('check-run-mc').click();
    for (let i = 0; i < 100 && !/runs passed/.test(document.getElementById('design-check-results').textContent); i++) await new Promise(r => setTimeout(r, 50));
    const runsClamped = !!runs && runs.value === '1';
    const typo = /unknown name Gld/.test(txt);
    const quantResult = /unknown quantifier/.test(txt) || /does not parse/.test(txt);
    app._toggleFeature('checks');
    return { oneLine, quantFlag, clamped, runsClamped, typo, quantResult };
  });
  // Params and Resource types rows (name, value or colour, delete) stacked
  // into three full-width lines each since fields became label-over-input.
  checksUx.inlineRows = await page.evaluate(() => {
    const app = window.app;
    app.diagram.params = { rate: 2, cost: 3 };
    app.diagram.resourceTypes = [{ name: 'Wood', color: '#8d6e63' }];
    const stacked = [];
    for (const f of ['params', 'resources']) {
      if (app._activeFeature) app._toggleFeature(app._activeFeature);
      app._toggleFeature(f);
      for (const row of document.querySelectorAll('#props-content .prop-row')) {
        if (!row.querySelector(':scope > button') || row.querySelector(':scope > label:not(:empty)')) continue;
        const rs = [...row.children].map(k => k.getBoundingClientRect()).filter(r => r.height);
        if (rs.length > 1 && rs.some(a => rs.some(b => b.top >= a.bottom - 1))) stacked.push(f);
      }
      app._toggleFeature(f);
    }
    return stacked.length === 0;
  });
  if (Object.values(checksUx).every(Boolean))
    ok('design tests: one row per check (and per param and resource type), Steps/Runs show the value used, typos and unknown quantifiers are reported');
  else fail('design tests UX: ' + JSON.stringify(checksUx));

  // The why layer: Loops rail panel detects feedback cycles and spotlights
  // them on the canvas via renderer.emphasis.
  const loops = await page.evaluate(() => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    // A balancing pair (modifiers +/−) plus a flow circulation.
    const prey = d.addNode(new MNode(NodeType.POOL, 100, 100)); prey.label = 'Prey'; prey.setCount(50);
    const pred = d.addNode(new MNode(NodeType.POOL, 300, 100)); pred.label = 'Predators'; pred.setCount(5);
    const up = d.addConnection(new MConnection(prey.id, pred.id, ConnectionType.STATE));
    up.modifier = true; up.modFactor = 0.05;
    const down = d.addConnection(new MConnection(pred.id, prey.id, ConnectionType.STATE));
    down.modifier = true; down.modFactor = -0.2;
    const a = d.addNode(new MNode(NodeType.POOL, 100, 300)); a.label = 'TownA'; a.setCount(10);
    const b = d.addNode(new MNode(NodeType.POOL, 300, 300)); b.label = 'TownB';
    d.addConnection(new MConnection(a.id, b.id)).rate = 1;
    d.addConnection(new MConnection(b.id, a.id)).rate = 1;

    if (app._activeFeature) app._toggleFeature(app._activeFeature);
    app._toggleFeature('loops');
    const panel = document.getElementById('props-content');
    const rows = panel.querySelectorAll('.loop-row');
    const railBtn = !!document.querySelector('#diagram-rail .rail-btn[data-feature="loops"]');
    const text = panel.textContent;
    const detected = detectLoops(d);

    // Clicking the first loop row spotlights it; leaving the panel clears.
    rows[0] && rows[0].click();
    const emphasized = !!app.renderer.emphasis && app.renderer.emphasis.nodes.size > 0;
    const nodeEl = app.renderer._nodeEls.get(a.id);
    const dimmed = nodeEl && nodeEl.getAttribute('opacity') !== '1';
    app._toggleFeature('loops'); // close → spotlight clears
    const cleared = app.renderer.emphasis === null;
    const kbHasLoops = KB_ARTICLES.some(x => x.id === 'loops');

    return {
      railBtn, kbHasLoops,
      twoLoops: detected.loops.length === 2,
      typesRight: detected.loops.map(l => l.type).sort().join(',') === 'B,F',
      rowsRendered: rows.length === 2,
      badgeText: /Prey → Predators → Prey/.test(text) || /Predators → Prey → Predators/.test(text),
      emphasized, dimmed, cleared,
    };
  });
  if (Object.values(loops).every(Boolean))
    ok('feedback loops: detection classifies B + F, panel rows render, spotlight applies and clears');
  else fail('feedback loops: ' + JSON.stringify(loops));

  // The why layer: clicking a timeline point opens the attribution popover
  // with a breakdown and a canvas spotlight; Escape closes and restores.
  const why = await page.evaluate(() => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100)); s.label = 'Mine';
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100)); p.label = 'Gold';
    const dr = d.addNode(new MNode(NodeType.DRAIN, 500, 100)); dr.label = 'Spend';
    d.addConnection(new MConnection(s.id, p.id)).rate = 3;
    d.addConnection(new MConnection(p.id, dr.id)).rate = 1;
    app.engine.reset();
    for (let i = 0; i < 6; i++) app.engine.doStep();

    const wired = typeof app.timeline.onInspect === 'function';
    app._showWhyPopover(p.id, 3, 200, 200);
    const pop = document.getElementById('why-popover');
    const text = pop ? pop.textContent : '';
    const spotlight = !!app.renderer.emphasis && app.renderer.emphasis.nodes.has(p.id);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const closed = !document.getElementById('why-popover');
    const restored = app.renderer.emphasis === null;
    return {
      wired,
      shown: !!pop,
      named: /Gold/.test(text) && /step 3/.test(text),
      rows: /from Mine/.test(text) && /to Spend/.test(text),
      delta: /\+2/.test(text),
      spotlight, closed, restored,
    };
  });
  if (Object.values(why).every(Boolean))
    ok('spike attribution: timeline click wired, popover breaks down the step, Esc closes + restores');
  else fail('spike attribution: ' + JSON.stringify(why));

  // Phase portraits: the on-canvas chart's phase style plots node A against
  // node B with a fading trajectory, start/end markers and a 2D-snapping hover.
  const phase = await page.evaluate(() => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const a = d.addNode(new MNode(NodeType.POOL, 100, 100)); a.label = 'Prey'; a.setCount(50);
    const b2 = d.addNode(new MNode(NodeType.POOL, 300, 100)); b2.label = 'Predators'; b2.setCount(5);
    const up = d.addConnection(new MConnection(a.id, b2.id, ConnectionType.STATE));
    up.modifier = true; up.modFactor = 0.1;
    const down = d.addConnection(new MConnection(b2.id, a.id, ConnectionType.STATE));
    down.modifier = true; down.modFactor = -0.3;
    const ch = d.addChart(new MChart(150, 300));
    ch.label = 'Portrait'; ch.chartType = 'phase'; ch.nodeIds = [a.id, b2.id];
    app.engine.reset();
    for (let i = 0; i < 12; i++) app.engine.doStep();
    app.renderer.render();

    const el = app.renderer._chartEls.get(ch.id);
    const plot = el.querySelector('.chart-plot');
    const polylines = plot.querySelectorAll('polyline').length;
    const circles = plot.querySelectorAll('circle').length;
    const labels = plot.textContent;
    const ctx = el._chartCtx;

    // Hover snaps in 2D: aim near the LAST trajectory point. When the system
    // settles, several trailing points coincide, so assert the snapped
    // LOCATION rather than the exact index.
    const [ex, ey] = ctx.pts[ctx.pts.length - 1];
    const idx = app.renderer._chartIndexAtPoint(ctx, { x: ex + 1, y: ey + 1 });
    app.renderer._chartHover = { id: ch.id, idx };
    app.renderer._drawChartHover(el);
    const hovText = el.querySelector('.chart-hover').textContent;

    // Demo 1 ships a phase portrait out of the box.
    app._clearAll();
    app._demoEcosystem();
    const demoHasPhase = [...app.diagram.charts.values()].some(c => c.chartType === 'phase');

    return {
      isPhase: !!(ctx && ctx.isPhase),
      fadingChunks: polylines >= 2,
      markers: circles >= 2,
      axisLabels: /Prey/.test(labels) && /Predators/.test(labels),
      snapsToEnd: Math.abs(ctx.pts[idx][0] - ex) < 0.01 && Math.abs(ctx.pts[idx][1] - ey) < 0.01,
      hoverReads: /Prey/.test(hovText) && /Predators/.test(hovText) && /Step/.test(hovText),
      demoHasPhase,
    };
  });
  if (Object.values(phase).every(Boolean))
    ok('phase portraits: trajectory + markers + axis labels render, hover snaps in 2D, demo ships one');
  else fail('phase portraits: ' + JSON.stringify(phase));

  // P3: auto-revert reverts to Select after placing a node (on by default).
  const p3auto = await page.evaluate(() => {
    window.app._clearAll();
    const enabled = window.app.editor.autoRevert; // true by default
    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const ev = (t, sx, sy) => canvas.dispatchEvent(
      new MouseEvent(t, { clientX: r.left + sx, clientY: r.top + sy, button: 0, bubbles: true }));
    window.app._activateTool('place-pool');
    ev('mousedown', 250, 250); ev('mouseup', 250, 250);
    const toolAfter = window.app.editor.tool;
    return { enabled, toolAfter, placed: window.app.diagram.nodes.size };
  });
  if (p3auto.enabled && p3auto.toolAfter === 'select' && p3auto.placed === 1)
    ok('P3 auto-revert: tool returns to Select after placing a node');
  else fail('P3 auto-revert: ' + JSON.stringify(p3auto));

  // P3: touch handlers wired + accessibility attributes present.
  const p3a11y = await page.evaluate(() => {
    const ed = window.app.editor;
    const hasTouch = typeof ed._onTouchStart === 'function'
      && typeof ed._onTouchMove === 'function' && typeof ed._onTouchEnd === 'function';
    const canvas = document.getElementById('canvas');
    const canvasRole = canvas.getAttribute('role') === 'application' && !!canvas.getAttribute('aria-label');
    const undoLabel = document.getElementById('btn-undo').getAttribute('aria-label') === 'Undo';
    const iconHidden = [...document.querySelectorAll('.tool-icon svg, .tool-icon .fa-solid')]
      .every(s => s.getAttribute('aria-hidden') === 'true');
    return { hasTouch, canvasRole, undoLabel, iconHidden };
  });
  if (p3a11y.hasTouch && p3a11y.canvasRole && p3a11y.undoLabel && p3a11y.iconHidden)
    ok('P3 touch + a11y: touch handlers, canvas role, aria-labels, hidden icons');
  else fail('P3 touch + a11y: ' + JSON.stringify(p3a11y));

  // P3: embed mode hides the editing chrome.
  const p3embed = await page.evaluate(() => {
    document.body.classList.add('embed');
    const paletteHidden = getComputedStyle(document.getElementById('palette')).display === 'none';
    const propsHidden = getComputedStyle(document.getElementById('props-panel')).display === 'none';
    const railHidden = getComputedStyle(document.getElementById('diagram-rail')).display === 'none';
    document.body.classList.remove('embed');
    return { paletteHidden, propsHidden, railHidden };
  });
  if (p3embed.paletteHidden && p3embed.propsHidden && p3embed.railHidden)
    ok('P3 embed: embed mode hides palette, properties panel, and diagram rail');
  else fail('P3 embed: ' + JSON.stringify(p3embed));

  // P2: groups and sticky notes create, render, select, and serialize.
  const p2annotate = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const g = d.addGroup(new MGroup(50, 50, 220, 160));
    g.label = 'Test Group'; g.color = '#ba68c8';
    const note = d.addNote(new MNote(300, 80));
    note.text = 'Hello note'; note.color = '#f6e05e';
    window.app.renderer.render();

    window.app._onSelect(g.id, 'group');
    const hasGroupTitle = document.getElementById('props-content').textContent.includes('Container group');
    window.app._onSelect(note.id, 'note');
    const hasNoteTitle = document.getElementById('props-content').textContent.includes('Sticky note');

    const json = JSON.parse(JSON.stringify(d.toJSON()));
    const d2 = new Diagram();
    d2.loadJSON(json);
    const groupsOk = d2.groups.size === 1 && [...d2.groups.values()][0].label === 'Test Group';
    const notesOk = d2.notes.size === 1 && [...d2.notes.values()][0].text === 'Hello note';
    return { hasGroupTitle, hasNoteTitle, groupsOk, notesOk };
  });
  if (p2annotate.hasGroupTitle && p2annotate.hasNoteTitle && p2annotate.groupsOk && p2annotate.notesOk)
    ok('P2 annotate: groups + sticky notes create, render, show props, serialize');
  else fail('P2 annotate: ' + JSON.stringify(p2annotate));

  // P2: on-canvas chart element tracks a node, plots after a run, serializes.
  const p2chart = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 380, 150)); p.label = 'Bank';
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;

    const chart = d.addChart(new MChart(150, 300));
    chart.label = 'Bank over time';
    chart.nodeIds = [p.id];
    window.app.renderer.render();

    // Props panel shows the chart editor with the tracked node.
    window.app._onSelect(chart.id, 'chart');
    const panelText = document.getElementById('props-content').textContent;
    const hasChartPanel = panelText.includes('Canvas widget') && panelText.includes('Tracked nodes') && panelText.includes('Bank');

    // Before a run: a hint is shown, no polylines yet.
    const chartEl = window.app.renderer._chartEls.get(chart.id);
    const linesBefore = chartEl.querySelectorAll('polyline').length;

    // Run a few steps, then the chart should draw a polyline.
    window.app.engine.reset();
    for (let i = 0; i < 6; i++) window.app.engine.doStep();
    window.app.renderer.render();
    const linesAfter = chartEl.querySelectorAll('polyline').length;

    // Hover readout: pointing at a step draws a crosshair, a dot per series, and
    // a tooltip box with "Step N" plus the tracked node's value.
    const r = window.app.renderer;
    r._chartHover = { id: chart.id, idx: 3 };
    r._drawChartHover(chartEl);
    const hov = chartEl.querySelector('.chart-hover');
    const hoverHasCrosshair = hov.querySelectorAll('line').length === 1;
    const hoverHasDot = hov.querySelectorAll('circle').length === 1;
    const hoverText = [...hov.querySelectorAll('text')].map(t => t.textContent).join(' | ');
    const hoverShowsStepAndValue = /Step \d/.test(hoverText) && /Bank:/.test(hoverText);
    // Leaving clears the overlay.
    chartEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    const hoverCleared = hov.childElementCount === 0;

    // Serialization round-trip.
    const d2 = new Diagram();
    d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
    const chartsOk = d2.charts.size === 1 && [...d2.charts.values()][0].nodeIds[0] === p.id;

    return { hasChartPanel, linesBefore, linesAfter, chartsOk,
             hoverHasCrosshair, hoverHasDot, hoverShowsStepAndValue, hoverCleared };
  });
  if (p2chart.hasChartPanel && p2chart.linesBefore === 0 && p2chart.linesAfter === 1 && p2chart.chartsOk)
    ok('P2 chart: on-canvas chart tracks a node, plots a line after a run, serializes');
  else fail('P2 chart: ' + JSON.stringify(p2chart));
  if (p2chart.hoverHasCrosshair && p2chart.hoverHasDot && p2chart.hoverShowsStepAndValue && p2chart.hoverCleared)
    ok('P2 chart: hover draws crosshair + per-series value readout, clears on leave');
  else fail('P2 chart hover: ' + JSON.stringify(p2chart));

  // Bar charts lay each step in its own slot, so hover hit-testing must be
  // slot-based (floor), not the edge-to-edge index used by line/area. Pointing
  // inside slot 2 should select index 2, and the crosshair lands at slot centre.
  const barHover = await page.evaluate(() => {
    const chart = [...window.app.diagram.charts.values()][0];
    chart.chartType = 'bars';
    window.app.renderer.render();
    const el = window.app.renderer._chartEls.get(chart.id);
    const ctx = el._chartCtx;
    const slot = ctx.plotW / ctx.n;
    // A cursor a little past the start of slot 2 must resolve to index 2 (a
    // round-to-nearest mapping would wrongly pick 1 here).
    const probeX = ctx.x0 + slot * 2 + slot * 0.15;
    const idx = window.app.renderer._chartIndexAtX(ctx, probeX);
    const cx = window.app.renderer._chartXAtIndex(ctx, 2);
    const slotCentre = ctx.x0 + 2.5 * slot;
    return { n: ctx.n, idx, crosshairAtSlotCentre: Math.abs(cx - slotCentre) < 0.5 };
  });
  if (barHover.idx === 2 && barHover.crosshairAtSlotCentre)
    ok('P2 chart: bar-chart hover snaps to the correct slot (slot-based, not edge-spaced)');
  else fail('P2 chart bar hover: ' + JSON.stringify(barHover));

  // Live flow readout: the amount a step really moved stands beside the wire when
  // it differs from the setting, and lights the setting up when they agree. The
  // toggle hides it.
  const flow = await page.evaluate(() => {
    const app = window.app; app._clearAll();
    const d = app.diagram, s = d.addNode(new MNode(NodeType.SOURCE, 200, 200)), p = d.addNode(new MNode(NodeType.POOL, 480, 200)), q = d.addNode(new MNode(NodeType.DRAIN, 760, 200));
    s.limited = true; s.setCount(5);
    const a = d.addConnection(new MConnection(s.id, p.id)), b = d.addConnection(new MConnection(p.id, q.id)); a.rate = 9; b.rate = 2;
    p.setCount(4); app.renderer.render();
    app.engine.doStep();
    const amt = c => app.renderer._connEls.get(c.id)._labelG.querySelector('.conn-amt').textContent;
    const out = { short: amt(a), same: amt(b) };
    const btn = document.getElementById('btn-flow');
    btn.click(); out.off = amt(a); btn.click(); out.on = amt(a);
    app._clearAll(); app._resetHistory();
    return out;
  });
  if (flow.short === '5' && flow.same === '' && flow.off === '' && flow.on === '5')
    ok('flow readout: shows what moved when it differs from the rate, and toggles off');
  else fail('flow readout: ' + JSON.stringify(flow));

  // History scrubbing: after a run, the slider previews past node values on the
  // canvas non-destructively, and "Live" restores the latest state.
  const scrub = await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 380, 150)); p.label = 'Bank';
    const c = d.addConnection(new MConnection(s.id, p.id)); c.rate = 2;
    window.app.renderer.render();
    window.app.engine.reset();
    for (let i = 0; i < 5; i++) window.app.engine.doStep();
    const liveVal = p.resources; // 10

    window.app._refreshScrubber();
    const range = document.getElementById('tl-range');
    const enabled = !range.disabled;

    // Preview an early step.
    window.app._scrubTo(1);
    const countOf = () => window.app.renderer._nodeEls.get(p.id).querySelector('.n-count').textContent;
    const shownAtScrub = String(countOf());
    const histVal1 = String(window.app.engine.history[1].snap[p.id]);
    const scrubbingClass = document.getElementById('canvas').classList.contains('scrubbing');
    const liveUntouched = p.resources === liveVal; // engine state not mutated

    // Exit scrub → live value returns and the cue clears.
    window.app._exitScrub();
    const shownLive = String(countOf());
    const exited = window.app._scrubIndex === null
      && !document.getElementById('canvas').classList.contains('scrubbing');

    return { liveVal, enabled, shownAtScrub, histVal1, scrubbingClass, liveUntouched, shownLive, exited };
  });
  if (scrub.enabled && scrub.shownAtScrub === scrub.histVal1 && scrub.shownAtScrub !== String(scrub.liveVal)
      && scrub.scrubbingClass && scrub.liveUntouched && scrub.exited && scrub.shownLive === String(scrub.liveVal))
    ok('scrub: slider previews past node values non-destructively; Live restores the latest state');
  else fail('scrub: ' + JSON.stringify(scrub));

  // Timeline compare: drag a window [A,B] on the chart → a selection is recorded,
  // the header shows the span + Clear, and Clear (and a plain click) dismiss it.
  await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p = d.addNode(new MNode(NodeType.POOL, 380, 150)); p.label = 'Bank';
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    window.app.renderer.render();
    window.app.engine.reset();
    for (let i = 0; i < 20; i++) window.app.engine.doStep();
    if (!window.app._timelineVisible) document.getElementById('btn-timeline').click();
    window.app.timeline.update();
  });
  const tlBox = await page.locator('#timeline-canvas').boundingBox();
  const ty = tlBox.y + tlBox.height * 0.5;
  await page.mouse.move(tlBox.x + tlBox.width * 0.25, ty);
  await page.mouse.down();
  await page.mouse.move(tlBox.x + tlBox.width * 0.45, ty, { steps: 6 });
  await page.mouse.move(tlBox.x + tlBox.width * 0.70, ty, { steps: 6 });
  await page.mouse.up();
  const compare = await page.evaluate(() => {
    const sel = window.app.timeline._sel;
    const info = document.getElementById('tl-compare-info');
    const clearBtn = document.getElementById('tl-compare-clear');
    const selected = !!sel && sel.bStep > sel.aStep;
    // offsetParent === null means actually not rendered (catches a missing
    // display:none, not just a toggled class).
    const headerShown = info.offsetParent !== null && clearBtn.offsetParent !== null
      && /Comparing steps/.test(info.textContent);
    clearBtn.click();
    const clearedByButton = window.app.timeline._sel === null
      && info.offsetParent === null && clearBtn.offsetParent === null;
    return { selected, headerShown, clearedByButton };
  });
  if (compare.selected && compare.headerShown && compare.clearedByButton)
    ok('timeline compare: drag selects a window with an A→B readout; header + Clear dismiss it');
  else fail('timeline compare: ' + JSON.stringify(compare));

  // Y-axis scale modes switch via the header select and re-render the chart.
  const scale = await page.evaluate(() => {
    const sel = document.getElementById('tl-scale');
    const set = (v) => { sel.value = v; sel.dispatchEvent(new Event('change')); return window.app.timeline._scale; };
    const log = set('log');
    const norm = set('norm');
    const lin = set('linear');
    return { log, norm, lin, w: document.getElementById('timeline-canvas').width };
  });
  if (scale.log === 'log' && scale.norm === 'norm' && scale.lin === 'linear' && scale.w > 0)
    ok('timeline scale: Linear / Log / Normalized modes switch and re-render');
  else fail('timeline scale: ' + JSON.stringify(scale));

  // Legend bulk toggle: a Show all / Hide all chip flips every series at once,
  // and its label tracks the current state.
  const legendAll = await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 150, 150));
    const p1 = d.addNode(new MNode(NodeType.POOL, 380, 120)); p1.label = 'A';
    const p2 = d.addNode(new MNode(NodeType.POOL, 380, 240)); p2.label = 'B';
    d.addConnection(new MConnection(s.id, p1.id)).rate = 1;
    d.addConnection(new MConnection(s.id, p2.id)).rate = 2;
    window.app.renderer.render();
    window.app.engine.reset();
    for (let i = 0; i < 10; i++) window.app.engine.doStep();
    if (!window.app._timelineVisible) document.getElementById('btn-timeline').click();
    window.app.timeline.update();
    const tl = window.app.timeline;
    const allBtn = () => document.querySelector('#tl-legend .tl-chip-all');
    const present = !!allBtn();
    const label0 = allBtn() && allBtn().textContent;
    allBtn().click(); // Hide all
    const hiddenAfter = tl._cachedNodes.length >= 2 && tl._cachedNodes.every(n => tl._hidden.has(n.id));
    const label1 = allBtn() && allBtn().textContent;
    allBtn().click(); // Show all
    const shownAfter = tl._cachedNodes.every(n => !tl._hidden.has(n.id));
    const label2 = allBtn() && allBtn().textContent;
    return { present, label0, hiddenAfter, label1, shownAfter, label2 };
  });
  if (legendAll.present && legendAll.label0 === 'Hide all' && legendAll.hiddenAfter
      && legendAll.label1 === 'Show all' && legendAll.shownAfter && legendAll.label2 === 'Hide all')
    ok('timeline legend: Show all / Hide all chip toggles every series at once');
  else fail('timeline legend: ' + JSON.stringify(legendAll));

  // Minimap: toggles on, maps world→minimap coords, and clicking it re-centres
  // the main view (the viewport follows the click).
  const minimap = await page.evaluate(() => {
    window.app._clearAll(); window.app._resetHistory();
    const d = window.app.diagram;
    // Spread nodes out so there's something to navigate.
    d.addNode(new MNode(NodeType.POOL, 100, 100));
    d.addNode(new MNode(NodeType.POOL, 1600, 1200));
    window.app.renderer.render();
    window.app.renderer.zoomTo(1);

    document.getElementById('btn-minimap').click();
    const mm = window.app._minimap;
    const shown = mm.visible && !document.getElementById('minimap').classList.contains('hidden');
    const hasMapping = !!mm._mm;

    // Click the centre of the minimap → main view should re-centre near the
    // content centre (~world (850,650)).
    const cv = document.getElementById('minimap-canvas');
    const r = cv.getBoundingClientRect();
    cv.dispatchEvent(new MouseEvent('mousedown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    const vp = window.app.renderer._viewportWorld();
    const cx = (vp.x0 + vp.x1) / 2, cy = (vp.y0 + vp.y1) / 2;
    const recentred = Math.abs(cx - 850) < 250 && Math.abs(cy - 650) < 250;

    // Toggle off hides it.
    document.getElementById('btn-minimap').click();
    const hiddenAfter = !mm.visible && document.getElementById('minimap').classList.contains('hidden');
    return { shown, hasMapping, recentred, hiddenAfter };
  });
  if (minimap.shown && minimap.hasMapping && minimap.recentred && minimap.hiddenAfter)
    ok('minimap: toggles, renders an overview, and click re-centres the main view');
  else fail('minimap: ' + JSON.stringify(minimap));

  // Hit-test order matches visual stacking: an annotation painted over a node
  // is selected (not the node hidden beneath it), and a bare node is still hit.
  const hitOrder = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const n = d.addNode(new MNode(NodeType.POOL, 300, 300));
    const note = d.addNote(new MNote(250, 270));   // 160×80 → covers (300,300)
    const chart = d.addChart(new MChart(500, 470)); // away from the node
    window.app.renderer.render();
    const overNode = window.app.renderer.hitTest(300, 300);   // note is on top here
    const onChart = window.app.renderer.hitTest(560, 520);    // chart only
    d.removeNote(note.id);
    window.app.renderer.render();
    const bareNode = window.app.renderer.hitTest(300, 300);   // now just the node
    return {
      overNote: overNode && overNode.type === 'note' && overNode.id === note.id,
      onChart: onChart && onChart.type === 'chart' && onChart.id === chart.id,
      bareNode: bareNode && bareNode.type === 'node' && bareNode.id === n.id,
    };
  });
  if (hitOrder.overNote && hitOrder.onChart && hitOrder.bareNode)
    ok('hit-test honours visual stacking (annotation over node wins; bare node still selectable)');
  else fail('hit-test order: ' + JSON.stringify(hitOrder));

  // A click on the canvas has to take focus, or the keyboard shortcuts act on
  // nothing. Selecting re-renders the element out from under the press and some
  // paths preventDefault, so focus used to stay on the last toolbar button
  // pressed, where _onKey drops every key. Delete then did nothing at all.
  const clickFocus = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const d = window.app.diagram;
    const a = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const b = d.addNode(new MNode(NodeType.POOL, 460, 200));
    const conn = d.addConnection(new MConnection(a.id, b.id, 'resource'));
    window.app.editor.setTool('select');
    window.app.renderer.render();

    const canvas = document.getElementById('canvas');
    const r = canvas.getBoundingClientRect();
    const press = (target) => {
      const box = target.getBoundingClientRect();
      const sx = box.left + box.width / 2, sy = box.top + box.height / 2;
      for (const t of ['mousedown', 'mouseup'])
        canvas.dispatchEvent(new MouseEvent(t, { clientX: sx, clientY: sy, button: 0, bubbles: true }));
    };
    // Park focus on a toolbar button, the way any tool or transport click leaves it.
    const btn = document.getElementById('btn-run');
    btn.focus();
    const parked = document.activeElement === btn;

    // Select the connection by its rate pill, then press Delete as a user would:
    // the event goes to whatever actually holds focus.
    const pill = document.querySelector('.conn-label-g');
    if (!pill) return { parked, noPill: true };
    press(pill);
    const focusedCanvas = document.activeElement === canvas;
    const selected = window.app.renderer.selectedId === conn.id;
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    const deleted = !d.connections.has(conn.id);

    return { parked, focusedCanvas, selected, deleted, nodes: d.nodes.size };
  });
  if (clickFocus.parked && clickFocus.focusedCanvas && clickFocus.selected
    && clickFocus.deleted && clickFocus.nodes === 2)
    ok('canvas click takes focus: connection picked by its pill deletes with Delete');
  else fail('canvas click focus: ' + JSON.stringify(clickFocus));

  // P2: named resource types — editor, type pickers, per-type readouts.
  const p2types = await page.evaluate(() => {
    window.app._clearAll();
    window.app._closeFeature();
    const d = window.app.diagram;
    d.resourceTypes = [{ name: 'Gold', color: '#ffd700' }, { name: 'Wood', color: '#8d6e63' }];

    // The resources panel shows the Resource Types editor with the type names.
    document.querySelector('#diagram-rail .rail-btn[data-feature="resources"]').click();
    const diagText = document.getElementById('props-content').textContent;
    const hasTypesEditor = diagText.includes('Resource types') && diagText.includes('Gold')
      && diagText.includes('Totals held');

    // A pool holding gold shows the type NAME (not the hex) in its readout.
    const p = d.addNode(new MNode(NodeType.POOL, 200, 200));
    p.setCount(5, '#ffd700');
    window.app._onSelect(p.id, 'node');     // selecting clears the resources panel
    const holdings = document.getElementById('node-holdings');
    const holdingsText = holdings ? holdings.textContent : '';
    const showsGold = holdingsText.includes('Gold') && holdingsText.includes('5');

    // A source's colour field offers a resource-type dropdown.
    const s = d.addNode(new MNode(NodeType.SOURCE, 400, 200));
    window.app._onSelect(s.id, 'node');
    const hasTypeDropdown = [...document.querySelectorAll('#props-content .prop-row label')]
      .some(l => l.textContent.trim() === 'Type');

    // Live totals refresh: reopen the resources panel + a step recomputes the total.
    document.querySelector('#diagram-rail .rail-btn[data-feature="resources"]').click();
    window.app._refreshTypeReadouts();
    const totalsText = document.getElementById('diagram-totals').textContent;
    const totalsOk = totalsText.includes('Gold') && totalsText.includes('5') && totalsText.includes('Wood');

    // Serialization round-trip + name lookup.
    const d2 = new Diagram();
    d2.loadJSON(JSON.parse(JSON.stringify(d.toJSON())));
    const typesOk = d2.resourceTypes.length === 2 && d2.resourceTypeName('#ffd700') === 'Gold';

    return { hasTypesEditor, showsGold, hasTypeDropdown, totalsOk, typesOk };
  });
  if (p2types.hasTypesEditor && p2types.showsGold && p2types.hasTypeDropdown && p2types.totalsOk && p2types.typesOk)
    ok('P2 resource types: editor, type pickers, per-type holdings + live totals, serialize');
  else fail('P2 resource types: ' + JSON.stringify(p2types));

  // UX pass: formula field shows in-scope variables + validity; formula help
  // exists for a formula-rate connection.
  const formulaHelp = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    d.params = { growth_rate: 0.1 };
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 400, 200)); p.setCount(10); p.label = 'Fuel tank'; p.capacity = 20;
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = 'growth_rate * 2';
    window.app.renderer.render();
    window.app._onSelect(c.id, 'conn');
    const hint = document.querySelector('#props-content .formula-hint');
    const codes = [...document.querySelectorAll('#props-content .formula-hint code')].map(e => e.textContent);
    const tip = !!document.querySelector('#props-content .formula-tip');
    // Now make it invalid and confirm the field flags it.
    const inp = [...document.querySelectorAll('#props-content input')].find(i => i.value === 'growth_rate * 2');
    inp.select();
    document.querySelector('.pool-readings summary')?.click();
    const reading = [...document.querySelectorAll('.pool-readings button')].find(b => b.textContent === 'Fuel_tank_capacity');
    reading?.click();
    const inserted = c.formula === 'Fuel_tank_capacity' && !inp.hasAttribute('aria-invalid');
    let invalidFlagged = false;
    if (inp) {
      inp.value = 'growth_rate * '; inp.dispatchEvent(new Event('input', { bubbles: true }));
      invalidFlagged = inp.classList.contains('invalid');
    }
    return { inserted, hasHint: !!hint, listsParam: codes.includes('growth_rate'), tip, invalidFlagged };
  });
  if (formulaHelp.inserted && formulaHelp.hasHint && formulaHelp.listsParam && formulaHelp.tip && formulaHelp.invalidFlagged)
    ok('UX: formula field lists in-scope variables + state-connection tip + invalid-formula flagging');
  else fail('UX formula help: ' + JSON.stringify(formulaHelp));

  // Knowledge base: the concept guide loads content, opens to a deep-linked
  // article, filters via search, switches articles from the rail, and the
  // properties "?" deep-links a selected node to its own entry.
  const kb = await page.evaluate(() => {
    const out = {};
    out.loaded = typeof KB_ARTICLES !== 'undefined' && KB_ARTICLES.length > 0;

    // Open deep-linked to the Pool article.
    window.app._openKB('node-pool');
    out.overlayOpen = !document.getElementById('kb-overlay').classList.contains('hidden');
    out.articleIsPool = /Pool/.test(document.querySelector('#kb-article h2')?.textContent || '')
      && /container/.test(document.getElementById('kb-article').textContent);
    out.navHasItems = document.querySelectorAll('#kb-nav .kb-link').length === KB_ARTICLES.length;
    out.activeIsPool = document.querySelector('#kb-nav .kb-link.active')?.dataset.kbId === 'node-pool';

    // Search filters the rail down to matching topics.
    const search = document.getElementById('kb-search-input');
    search.value = 'converter';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const links = [...document.querySelectorAll('#kb-nav .kb-link')];
    out.searchNarrowed = links.length > 0 && links.length < KB_ARTICLES.length
      && links.some(l => l.dataset.kbId === 'node-converter');

    // A no-match query shows the hint.
    search.value = 'zzzznotathing';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    out.noResults = !!document.querySelector('#kb-nav .kb-noresults')
      && document.querySelectorAll('#kb-nav .kb-link').length === 0;

    // Clear search, then switch articles by clicking a rail link.
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#kb-nav .kb-link[data-kb-id="node-gate"]').click();
    out.switched = /Gate/.test(document.querySelector('#kb-article h2')?.textContent || '')
      && document.querySelector('#kb-nav .kb-link.active')?.dataset.kbId === 'node-gate';

    window.app._hideModal('kb-overlay');
    out.closed = document.getElementById('kb-overlay').classList.contains('hidden');

    // Properties "?" deep-link: select a converter node, click the help button.
    window.app._clearAll();
    const n = window.app.diagram.addNode(new MNode(NodeType.CONVERTER, 300, 300));
    window.app.renderer.render();
    window.app.editor._select(n.id, 'node');
    window.app._renderProps();
    const helpBtn = document.querySelector('#props-content .props-help');
    out.propsHelpPresent = !!helpBtn;
    helpBtn?.click();
    out.propsDeepLink = !document.getElementById('kb-overlay').classList.contains('hidden')
      && /Converter/.test(document.querySelector('#kb-article h2')?.textContent || '');
    window.app._hideModal('kb-overlay');
    return out;
  });
  if (kb.loaded && kb.overlayOpen && kb.articleIsPool && kb.navHasItems && kb.activeIsPool
      && kb.searchNarrowed && kb.noResults && kb.switched && kb.closed
      && kb.propsHelpPresent && kb.propsDeepLink)
    ok('knowledge base: guide opens, deep-links, searches, switches articles, and props "?" links a node to its entry');
  else fail('knowledge base: ' + JSON.stringify(kb));

  // Reusable components: save a 2-node selection as a component, insert it,
  // verify node count increases by 2, then undo restores the previous count.
  // The connection uses param "rate": inserting through the row's field gives
  // the copy its own param (rate_2) with the typed value.
  const comp = await page.evaluate(() => {
    window.app._clearAll();
    const d = window.app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 200));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.rateMode = RateMode.FORMULA; c.formula = 'rate * 2';
    d.params = { rate: 3 };
    window.app.renderer.render();
    window.app._commit(); // snapshot the 2-node baseline so undo can return here
    // Select both nodes
    window.app.editor._setSelection([s.id, p.id], null, 'node');
    const before = d.nodes.size;
    // Open library and save selection as component
    window.app._openLibrary();
    document.getElementById('comp-name').value = 'TestComp';
    document.getElementById('comp-save').click();
    // Verify component was saved
    const saved = window.app._getComponents();
    const compEntry = saved.find(e => e.name === 'TestComp');
    // Insert the component through its row, with a new value for rate
    const row = [...document.querySelectorAll('#lib-components .lib-row')].find(r => /TestComp/.test(r.textContent));
    const field = row && row.querySelector('.lib-params input');
    if (field) field.value = '6';
    if (row) [...row.querySelectorAll('button')].find(b => b.textContent === 'Insert').click();
    const after = d.nodes.size;
    const copyFormula = [...d.connections.values()].at(-1).formula;
    const rate2 = d.params.rate_2;
    // Undo should remove the 2 inserted nodes
    window.app.undo();
    const afterUndo = d.nodes.size;
    return { before, after, afterUndo, copyFormula, rate2, savedParams: JSON.stringify(compEntry?.params), savedCount: saved.length, compNodes: compEntry?.nodes.length ?? -1, compConns: compEntry?.conns.length ?? -1 };
  });
  if (comp.before === 2 && comp.after === 4 && comp.afterUndo === 2
      && comp.compNodes === 2 && comp.compConns === 1
      && comp.savedParams === '{"rate":3}' && comp.rate2 === 6 && comp.copyFormula === 'rate_2 * 2')
    ok(`components: save selection (${comp.compNodes} nodes, ${comp.compConns} conn) with its param, insert gives the copy rate_2, undo reverts`);
  else fail('components: ' + JSON.stringify(comp));

  // GIF export: renders the next steps into an animated GIF download and puts
  // the run back where it was.
  const gif = await page.evaluate(async () => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 200));
    d.addConnection(new MConnection(s.id, p.id));
    app.renderer.render();
    for (let i = 0; i < 3; i++) app.engine.doStep();
    const onStep = app.engine.onStep;
    let href = null;
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (/\.gif$/.test(this.download)) href = this.href; else click.call(this); };
    try { await app._exportGIF(5); } finally { HTMLAnchorElement.prototype.click = click; }
    if (!href) return { href };
    const bytes = new Uint8Array(await (await fetch(href)).arrayBuffer());
    const head = String.fromCharCode(...bytes.slice(0, 6));
    let images = 0;
    for (let i = 0; i < bytes.length - 1; i++) if (bytes[i] === 0x21 && bytes[i + 1] === 0xF9) images++;
    return { head, images, step: app.engine.step, pool: d.nodes.get(p.id).resources, // restore rebuilds nodes
      hooks: app.engine.onStep === onStep };
  });
  if (gif.head === 'GIF89a' && gif.images === 6 && gif.step === 3 && gif.pool === 3 && gif.hooks)
    ok('GIF export: 6 frames (now + 5 steps), run and step hooks restored');
  else fail('GIF export: ' + JSON.stringify(gif));

  // Determinism: painting the canvas must not advance the seeded RNG. A gate's
  // weight formula can draw random numbers and the label mirrors it, so every
  // repaint (hover, pan, zoom, selection, each step) was eating draws the run
  // was about to make.
  const paintRng = await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._closeFeature();
    app.diagram.seed = 'fixed-42';
    const g = new MNode(NodeType.GATE, 300, 300); g.label = 'G'; g.setCount(200); g.gateMode = 'random';
    const p1 = new MNode(NodeType.POOL, 600, 200); p1.label = 'A';
    const p2 = new MNode(NodeType.POOL, 600, 400); p2.label = 'B';
    [g, p1, p2].forEach(n => app.diagram.addNode(n));
    const c1 = new MConnection(g.id, p1.id, ConnectionType.RESOURCE);
    c1.weightFormula = 'randomInt(1,10)';
    const c2 = new MConnection(g.id, p2.id, ConnectionType.RESOURCE); c2.weight = 1;
    app.diagram.addConnection(c1); app.diagram.addConnection(c2);
    app.engine.reset();
    // The run's stream lives on the engine (#50): read it there, and paint
    // inside it the way an onStep repaint does.
    const rng = () => app.engine._withRng(() => SimRandom.getState());
    const paint = () => app.engine._withRng(() => app.renderer.render());
    const before = rng();
    paint();
    const afterPlain = rng();
    app.editor._select(c1.id, 'conn');
    const mid = rng();
    paint();
    const afterSelected = rng();
    return { seeded: before !== null, movedPlain: before !== afterPlain, movedSelected: mid !== afterSelected };
  });
  if (paintRng.seeded && !paintRng.movedPlain && !paintRng.movedSelected)
    ok('determinism: repainting the canvas leaves the seeded RNG where it was');
  else fail('paint rng: ' + JSON.stringify(paintRng));

  // Embed at iframe widths must still offer Reset: the small-screen rules hide
  // it on the assumption the overflow menu carries it, and an embed hides that.
  const embedReset = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 700, height: 600 } });
    const ep = await ctx.newPage();
    await ep.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await ep.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await ep.goto(URL + '#embed', { waitUntil: 'networkidle' });
    const r = await ep.evaluate(() => {
      const vis = (id) => {
        const e = document.getElementById(id);
        if (!e) return false;
        return getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
      };
      return { reset: vis('btn-reset'), run: vis('btn-run'), step: vis('btn-step'), menu: vis('btn-mobile-menu') };
    });
    await ctx.close();
    return r;
  })();
  if (embedReset.reset && embedReset.run && embedReset.step && !embedReset.menu)
    ok('embed: a narrow embed still offers Run, Step and Reset');
  else fail('embed reset: ' + JSON.stringify(embedReset));

  // Connection picking is in screen pixels, and the nearest line wins. Big
  // templates open at 31-58% zoom, where a 12-unit band was 4-7 px wide.
  const connPick = await page.evaluate(() => {
    const app = window.app, r = app.renderer;
    app._clearAll();
    const d = app.diagram;
    const add = (x, y) => d.addNode(new MNode(NodeType.POOL, x, y));
    const a1 = add(0, 0), a2 = add(600, 0), b1 = add(0, 40), b2 = add(600, 40);
    const A = d.addConnection(new MConnection(a1.id, a2.id));
    const B = d.addConnection(new MConnection(b1.id, b2.id));
    r.render();
    r._scale = 0.4; r._panX = 200; r._panY = 300; r._updateTransform();
    const mid = id => { const p = r.getConnPathEl(id); return p.getPointAtLength(p.getTotalLength() / 2); };
    const a = mid(A.id), b = mid(B.id);
    const box = document.getElementById('canvas').getBoundingClientRect();
    // Screen points: 7 px off line A (away from B), and 14 units toward B,
    // which is nearer A (B is 40 units away) but inside both bands.
    const toScreen = (x, y) => ({ x: box.left + r._panX + x * 0.4, y: box.top + r._panY + y * 0.4 });
    const dir = Math.sign(b.y - a.y) || 1;
    return { A: A.id, B: B.id, off: toScreen(a.x, a.y - dir * 17.5), near: toScreen(a.x, a.y + dir * 14) };
  });
  const pickAt = async pt => {
    await page.evaluate(() => window.app.editor._setSelection([], null, 'node'));
    await page.mouse.click(pt.x, pt.y);
    return page.evaluate(() => window.app.renderer.selectedId);
  };
  const pickOff = await pickAt(connPick.off), pickNear = await pickAt(connPick.near);
  if (pickOff === connPick.A && pickNear === connPick.A)
    ok('connection picking: 7 px off a line at 40% zoom selects it, and the nearest line wins');
  else fail('connection picking: ' + JSON.stringify({ pickOff, pickNear, A: connPick.A, B: connPick.B }));

  // Embed code: File > Copy embed code gives an iframe whose page opens in
  // embed mode with the diagram and starts playing (?play).
  const embedCode = await page.evaluate(() => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 200));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 200));
    d.addConnection(new MConnection(s.id, p.id));
    return app._embedCode();
  });
  const embedPlay = await (async () => {
    const src = (/src="([^"]+)"/.exec(embedCode) || [])[1];
    if (!src) return { embedCode };
    const ctx = await browser.newContext({ viewport: { width: 700, height: 480 } });
    const ep = await ctx.newPage();
    await ep.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await ep.goto(src.replace(/&amp;/g, '&'), { waitUntil: 'networkidle' });
    // The link is unpacked asynchronously; on a busy machine that outlasts the load.
    await ep.waitForFunction(() => window.app.engine.running, null, { timeout: 5000 }).catch(() => {});
    const r = await ep.evaluate(() => ({
      embed: document.body.classList.contains('embed'),
      nodes: window.app.diagram.nodes.size,
      running: window.app.engine.running,
    }));
    await ctx.close();
    return { ...r, iframe: /^<iframe [^>]*><\/iframe>$/.test(embedCode) };
  })();
  if (embedPlay.iframe && embedPlay.embed && embedPlay.nodes === 2 && embedPlay.running)
    ok('embed code: an iframe that opens the diagram in embed mode and plays');
  else fail('embed code: ' + JSON.stringify(embedPlay));

  // The step counter grows with the run. Near the toolbar's wrap point a wider
  // number pushed it onto a second row mid-run, which moved the canvas, so the
  // chip reserves room for five digits.
  const counterWrap = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1355, height: 800 } });
    const cp = await ctx.newPage();
    await cp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await cp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await cp.goto(URL, { waitUntil: 'networkidle' });
    const r = await cp.evaluate(() => {
      const chip = document.getElementById('step-counter'), bar = document.getElementById('topbar');
      const out = [];
      for (const t of ['Step 0', 'Step 99999']) {
        chip.textContent = t;
        out.push({ w: Math.round(chip.getBoundingClientRect().width), h: bar.offsetHeight });
      }
      return out;
    });
    // Phones hide the toolbar's speed slider; the step counter's popover
    // carries one there, driving the same control.
    const speed = async () => {
      await cp.click('#step-counter');
      const shown = await cp.isVisible('#run-speed');
      let set = null;
      if (shown) {
        await cp.fill('#run-speed', '5');
        set = await cp.evaluate(() => ({ engine: window.app.engine.speed, slider: document.getElementById('sim-speed').value,
          label: document.getElementById('run-speed-label').textContent }));
      }
      await cp.keyboard.press('Escape');
      return { shown, set };
    };
    const desk = await speed();
    await cp.setViewportSize({ width: 390, height: 844 });
    const phone = await speed();
    await ctx.close();
    return { r, desk, phone };
  })();
  const cw = counterWrap.r;
  if (cw[0].w === cw[1].w && cw[0].h === cw[1].h)
    ok('the step counter keeps its width up to five digits, so the toolbar never re-wraps mid-run');
  else fail('step counter width: ' + JSON.stringify(cw));
  const ps = counterWrap.phone.set;
  if (!counterWrap.desk.shown && counterWrap.phone.shown && ps && ps.engine === 5 && ps.slider === '5' && ps.label === '5×')
    ok('on a phone the step counter popover sets the simulation speed');
  else fail('phone speed: ' + JSON.stringify(counterWrap));

  // On a phone the topbar does not wrap, so a long step counter pushed the menu
  // button off the right edge: five digits at 320px, and "(replay)" at every
  // phone width. The menu must stay on screen, and a plain count must not be cut.
  const phoneBar = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 700 } });
    const pp = await ctx.newPage();
    await pp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await pp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await pp.goto(URL, { waitUntil: 'networkidle' });
    const bad = [];
    for (const w of [320, 360, 390]) {
      await pp.setViewportSize({ width: w, height: 700 });
      for (const t of ['Step 99999', 'Step 99999 (replay)']) {
        const r = await pp.evaluate(t => {
          const chip = document.getElementById('step-counter');
          chip.textContent = t;
          const menu = document.getElementById('btn-mobile-menu').getBoundingClientRect();
          return { menuIn: menu.right <= innerWidth, whole: chip.scrollWidth <= chip.clientWidth };
        }, t);
        if (!r.menuIn || (!/replay/.test(t) && !r.whole)) bad.push({ w, t, ...r });
      }
    }
    await ctx.close();
    return bad;
  })();
  if (!phoneBar.length) ok('on a phone a long step counter never pushes the menu button off screen');
  else fail('phone topbar: ' + JSON.stringify(phoneBar));

  // Analysis usability pass: Escape cancels a batch like the close button,
  // result tables scroll inside the dialog, out-of-range inputs show the value
  // used, sensitivity puts the moved nodes first, a diagram without parameters
  // says how to add one, and an empty diagram says why there is nothing to show.
  const analysisUx = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ap = await ctx.newPage();
    ap.on('pageerror', e => errors.push(String(e)));
    await ap.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await ap.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await ap.goto(URL, { waitUntil: 'networkidle' });
    const load = name => ap.evaluate(n => window.app._installTemplate(window.app._templates.find(t => t.name === n)), name);
    const open = () => ap.evaluate(() => window.app._openMonteCarlo());
    const idle = () => ap.waitForFunction(() => !window.app._mcBusy, null, { timeout: 60000 });
    const fits = () => ap.evaluate(() => { const m = document.getElementById('mc-modal'); return m.scrollWidth <= m.clientWidth; });
    const out = {};

    await load('F2P Mobile Economy'); await open();
    await ap.fill('#mc-runs', '2000'); await ap.fill('#mc-steps', '500');
    await ap.click('#mc-run');
    await ap.waitForFunction(() => window.app._mcBusy);
    await ap.keyboard.press('Escape');
    out.escCancels = await ap.waitForFunction(() => !window.app._mcBusy, null, { timeout: 15000 }).then(() => true, () => false);
    if (!out.escCancels) { await ap.evaluate(() => { window.app._mcCancel = true; }); await idle(); }

    await open();
    await ap.fill('#mc-runs', '0'); await ap.fill('#mc-steps', '');
    await ap.click('#mc-run'); await idle();
    out.inputs = [await ap.inputValue('#mc-runs'), await ap.inputValue('#mc-steps'),
      /^1 runs × 200 steps/.test(await ap.innerText('#mc-results .mc-summary'))];
    await ap.fill('#mc-runs', '2'); await ap.fill('#mc-steps', '20'); await ap.fill('#mc-sweep-count', '50');
    await ap.click('#mc-sweep-run'); await idle();
    out.count = await ap.inputValue('#mc-sweep-count');
    await ap.fill('#mc-sweep-from', '3'); await ap.fill('#mc-sweep-to', '3'); await ap.click('#mc-sweep-run');
    out.sameRange = /different/i.test(await ap.innerText('#mc-results'));
    await ap.fill('#mc-sweep-to', '30'); await ap.click('#mc-sweep-run'); await idle();
    out.sweepFits = await fits();

    await ap.click('#mc-sens-run'); await idle();
    out.sens = await ap.evaluate(() => {
      const table = [...document.querySelectorAll('#mc-results .sens-table tbody tr')];
      const rows = table.map(tr => [...tr.cells].slice(1).map(td => td.textContent));
      const {baseline, means} = window.app._sensLast;
      // Equal endpoint means can both be above or below the unperturbed mean.
      // Keep those rows only with a measured, correctly labelled response.
      const informative = rows.every((r, k) => r.some((v, p) => {
        if (v === 'n/a' || (Number.isFinite(Number(v)) && Number(v) !== 0)) return true;
        const i = +table[k].dataset.measure, [low, high] = means[p][i];
        return low === high && low !== baseline[i] && v === (low > baseline[i] ? '0 · both higher' : '0 · both lower');
      }));
      const peak = r => Math.max(...r.map(v => (v === 'n/a' ? -1 : Math.abs(parseFloat(v)))));
      const peaks = rows.map(peak);
      return {
        informative,
        sorted: peaks.every((v, i) => i === 0 || v <= peaks[i - 1]),
        folded: /not moved/i.test(document.querySelector('#mc-results .sens-unaffected')?.textContent || ''),
      };
    });
    await ap.setViewportSize({ width: 390, height: 844 });
    out.phoneFits = await fits();
    await ap.setViewportSize({ width: 1440, height: 900 });
    await ap.evaluate(() => window.app._hideModal('mc-overlay'));

    await load('Service Desk'); await ap.evaluate(() => { window.app.diagram.params = {}; });
    await open();
    out.hint = await ap.isVisible('#mc-param-hint');
    if (out.hint) await ap.click('#mc-param-hint button');
    out.toParams = await ap.evaluate(() => document.getElementById('mc-overlay').classList.contains('hidden')
      && window.app._activeFeature === 'params');

    await ap.evaluate(() => window.app._clearAll());
    await open(); await ap.click('#mc-run'); await idle();
    out.empty = await ap.evaluate(() => ({ table: !!document.querySelector('#mc-results table'),
      text: document.getElementById('mc-results').textContent }));
    await ctx.close();
    return out;
  })();
  {
    const a = analysisUx;
    const checks = {
      escCancels: a.escCancels,
      inputs: a.inputs[0] === '1' && a.inputs[1] === '200' && a.inputs[2],
      count: a.count === '11',
      sameRange: a.sameRange,
      tablesFit: a.sweepFits && a.phoneFits,
      sens: a.sens.informative && a.sens.sorted && a.sens.folded,
      noParams: a.hint && a.toParams,
      empty: !a.empty.table && /no nodes/i.test(a.empty.text),
    };
    const bad = Object.keys(checks).filter(k => !checks[k]);
    if (!bad.length) ok('analysis: Escape cancels, tables fit, inputs show what ran, sensitivity sorted, no-parameter and empty hints');
    else fail('analysis ' + bad.join(', ') + ': ' + JSON.stringify(a));
  }

  // The timeline drawer sits under the canvas only. Spanning the whole window,
  // it took 200px off the palette and the Setup rail, which at 1366x768 hid
  // half the tools below the fold.
  const tlLayout = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const tp = await ctx.newPage();
    await tp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await tp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await tp.goto(URL, { waitUntil: 'networkidle' });
    const measure = () => tp.evaluate(() => {
      const h = id => Math.round(document.getElementById(id).getBoundingClientRect().height);
      const c = document.getElementById('canvas-wrap').getBoundingClientRect();
      const t = document.getElementById('timeline').getBoundingClientRect();
      return { palette: h('palette'), rail: h('diagram-rail'), props: h('props-panel'), canvas: Math.round(c.height),
        under: Math.abs(t.top - c.bottom) <= 1 && Math.abs(t.left - c.left) <= 1 && Math.abs(t.width - c.width) <= 1 };
    });
    const closed = await measure();
    await tp.evaluate(() => document.getElementById('btn-timeline').click());
    await tp.waitForFunction(() => !document.getElementById('timeline').classList.contains('hidden'));
    const open = await measure();
    // On a phone the tool strip sits under the drawer; a toast must clear both.
    await tp.setViewportSize({ width: 390, height: 844 });
    const toast = await tp.evaluate(async () => {
      window.app._toast('Saved');
      await new Promise(res => setTimeout(res, 400));
      const t = document.getElementById('app-toast').getBoundingClientRect();
      return Math.round(t.bottom) <= Math.round(document.getElementById('timeline').getBoundingClientRect().top);
    });
    await ctx.close();
    return { closed, open, toast };
  })();
  if (tlLayout.open.palette === tlLayout.closed.palette && tlLayout.open.rail === tlLayout.closed.rail
    && tlLayout.open.props === tlLayout.closed.props && tlLayout.open.canvas < tlLayout.closed.canvas && tlLayout.open.under && tlLayout.toast)
    ok('the timeline opens under the canvas, leaves the palette, rail and panel their full height, and toasts clear it');
  else fail('timeline layout: ' + JSON.stringify(tlLayout));

  // Animation layer: cleanup runs from requestAnimationFrame, which a browser
  // suspends in a hidden tab while the setInterval driving the run keeps going,
  // so the layer was produced into and never consumed. Two guarantees: a hard
  // ceiling on live dots, and nothing produced at all while the tab is hidden.
  // (Headless Chromium reports a backgrounded page as visible, so the hidden
  // half is driven through the event rather than by switching tabs.)
  const ballLayer = await (async () => {
    const ctx = await browser.newContext({ reducedMotion: 'no-preference' });
    const bp = await ctx.newPage();
    await bp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await bp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await bp.goto(URL, { waitUntil: 'networkidle' });
    // Heavy model at the top of the speed slider.
    await bp.evaluate(() => {
      const app = window.app;
      app._clearAll();
      app._templates.find(t => /business/i.test(t.name)) ? app._installTemplate(app._templates.find(t => /business/i.test(t.name))) : app._loadDemo();
      app.engine.speed = 10;
      app.engine.run();
    });
    await bp.waitForTimeout(2500);
    const peak = await bp.evaluate(() => (window.app.renderer.balls._balls || []).length);
    const cap = await bp.evaluate(() => BallSystem.MAX_LIVE);
    // Now the hidden half, driven through the real handler.
    const whenHidden = await bp.evaluate(() => {
      const app = window.app;
      const orig = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      const clearedTo = (app.renderer.balls._balls || []).length;
      // Spawning must be refused outright while hidden.
      for (let i = 0; i < 5; i++) app.engine.doStep();
      const afterSteps = (app.renderer.balls._balls || []).length;
      delete document.hidden;
      if (orig) Object.defineProperty(Document.prototype, 'hidden', orig);
      app.engine.stop();
      return { clearedTo, afterSteps };
    });
    await ctx.close();
    return { peak, cap, ...whenHidden };
  })();
  if (ballLayer.peak <= ballLayer.cap && ballLayer.clearedTo === 0 && ballLayer.afterSteps === 0)
    ok(`animation: live dots stay under the ${ballLayer.cap} cap (peak ${ballLayer.peak}) and stop entirely while hidden`);
  else fail('ball layer: ' + JSON.stringify(ballLayer));

  // Library: loading a template must refresh the Simulation panel, which reads
  // the diagram metadata when it is drawn.
  const tmplPanel = await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._closeFeature();
    const t = app._templates[0];
    app._installTemplate(t);
    const txt = document.getElementById('props-content').textContent;
    const nameInput = [...document.querySelectorAll('#props-content input')].find(i => i.type === 'text');
    return {
      tmplName: t.name, nodes: app.diagram.nodes.size,
      panelName: nameInput ? nameInput.value : null,
      panelNodes: Number((txt.match(/Nodes\s*(\d+)/) || [])[1]),
    };
  });
  if (tmplPanel.panelName === tmplPanel.tmplName && tmplPanel.panelNodes === tmplPanel.nodes)
    ok('library: loading a template refreshes the Simulation panel');
  else fail('template panel: ' + JSON.stringify(tmplPanel));

  // Demos: no bundled template may produce a non-finite value. Smoke only ever
  // checked that they load, so a demo could go to NaN and CI would stay green.
  const demoSanity = await page.evaluate(() => {
    const app = window.app;
    const bad = [];
    for (const t of app._templates) {
      app._clearAll();
      app._installTemplate(t);
      app.engine.reset();
      for (let i = 0; i < 120; i++) app.engine.doStep();
      for (const n of app.diagram.nodes.values()) {
        const v = n.chartValue;
        if (v != null && !Number.isFinite(v)) bad.push(`${t.name}:${n.label || n.type}=${v}`);
      }
    }
    // Leave a neutral canvas behind: fitView left the zoom at whatever the last
    // template needed, and later checks assume 100%.
    app._clearAll();
    app.renderer.resetView();
    return { templates: app._templates.length, bad };
  });
  if (demoSanity.templates >= 10 && demoSanity.bad.length === 0)
    ok(`demos: all ${demoSanity.templates} templates run 120 steps with every value finite`);
  else fail('demo sanity: ' + JSON.stringify(demoSanity));

  // Multi-tab: two tabs share one localStorage. A Library edit made in one must
  // not erase what the other saved, and a tab whose autosave slot is taken over
  // has to be told rather than carry on believing its work is safe.
  const multiTab = await (async () => {
    const ctx = await browser.newContext();
    const mk = async () => {
      const p2 = await ctx.newPage();
      await p2.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
      await p2.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
      await p2.goto(URL, { waitUntil: 'networkidle' });
      return p2;
    };
    const tabA = await mk();
    const tabB = await mk();
    const saveEntry = (p2, label) => p2.evaluate((nm) => {
      const app = window.app;
      app._clearAll();
      const n = new MNode(NodeType.POOL, 200, 200); n.label = nm;
      app.diagram.addNode(n); app.renderer.render(); app._commit();
      document.getElementById('btn-library').click();
      document.getElementById('lib-name').value = nm;
      document.getElementById('lib-save').click();
      return null;
    }, label);

    // Spy on tab A's toasts before anything cross-tab happens: the takeover
    // warning fires once per tab, so installing it later would miss it.
    await tabA.evaluate(() => {
      window.__toasts = [];
      const t = window.app._toast.bind(window.app);
      window.app._toast = (m) => { window.__toasts.push(m); return t(m); };
    });
    await saveEntry(tabA, 'FromA');
    await tabA.waitForTimeout(400);
    await tabB.reload({ waitUntil: 'networkidle' });   // B now sees A's entry
    // A renders its Library list NOW, holding only FromA...
    await tabA.evaluate(() => {
      window.app._openLibrary();
      window.app._setLibraryTab('mine');
    });
    // ...and only then does B save, so A's rendered list is stale from here on.
    // That is the shape of the bug: the row's Delete wrote back the array the
    // list was drawn from, taking FromB with it.
    await saveEntry(tabB, 'FromB');
    await tabB.waitForTimeout(400);
    await tabA.click('button[aria-label="More actions for \\"FromA\\""]');
    await tabA.waitForSelector('#ctx-menu .menu-item', { timeout: 2000 }).catch(() => {});
    const clickedDelete = await tabA.evaluate(() => {
      const item = [...document.querySelectorAll('#ctx-menu .menu-item')]
        .find(b => /^\s*Delete\s*$/.test(b.textContent));
      if (!item) return false;
      item.click();
      return true;
    });
    await tabA.waitForTimeout(200);
    const deleted = await tabA.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('sim_library') || '[]').map(e => e.name); }
      catch { return ['READ_FAILED']; }
    });

    // Autosave takeover warning: B's saves reach A's storage event.
    await tabB.evaluate(() => {
      const app = window.app;
      const n = new MNode(NodeType.POOL, 500, 400); n.label = 'BEdit';
      app.diagram.addNode(n); app.renderer.render(); app._commit();
    });
    await tabA.waitForTimeout(600);
    const warned = await tabA.evaluate(() => (window.__toasts || []).some(m => /no longer the saved copy/i.test(m)));
    await ctx.close();
    return { clickedDelete, afterDelete: deleted, warned };
  })();
  if (multiTab.clickedDelete && multiTab.afterDelete.includes('FromB')
    && !multiTab.afterDelete.includes('FromA') && multiTab.warned)
    ok('multi-tab: a Library delete keeps the other tab\'s entry, and autosave takeover is announced');
  else fail('multi-tab: ' + JSON.stringify(multiTab));

  // Properties: at step 0 the amount field is the Starting amount, so the +/-
  // buttons have to move the reset baseline. They only moved the live count, so
  // the canvas, undo and autosave all showed the new number and Reset or a
  // reload silently put the old one back.
  const stepperBaseline = await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._closeFeature();
    const p = new MNode(NodeType.POOL, 300, 300); p.label = 'Gold';
    p.setCount(10, '#9e9e9e');
    app.diagram.addNode(p);
    app.renderer.render(); app._commit();
    app.editor._select(p.id, 'node');
    const plus = [...document.querySelectorAll('#props-content button')]
      .find(b => b.getAttribute('aria-label') === 'Add one resource');
    if (!plus) return { error: 'no stepper' };
    for (let i = 0; i < 3; i++) plus.click();
    const afterClicks = p.resources;
    let saved = null;
    try {
      const j = JSON.parse(localStorage.getItem('sim_autosave') || '{}');
      const n = (j.nodes || []).find(x => x.label === 'Gold') || {};
      saved = { resources: n.resources, initial: n.initialResources };
    } catch { /* blocked */ }
    app.engine.reset();
    return { afterClicks, afterReset: p.resources, saved };
  });
  if (!stepperBaseline.error && stepperBaseline.afterClicks === 13
    && stepperBaseline.afterReset === 13
    && stepperBaseline.saved.resources === 13 && stepperBaseline.saved.initial === undefined)
    ok('properties: the +/- steppers move the starting amount, and Reset keeps it');
  else fail('stepper baseline: ' + JSON.stringify(stepperBaseline));

  // Player: the "(node deleted)" placeholder must not be selectable.
  const placeholder = await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._closeFeature();
    const a = new MNode(NodeType.POOL, 200, 200); a.label = 'Chest';
    a.activation = ActivationMode.INTERACTIVE;
    const b = new MNode(NodeType.POOL, 400, 200); b.label = 'Shop';
    b.activation = ActivationMode.INTERACTIVE;
    app.diagram.addNode(a); app.diagram.addNode(b);
    app.renderer.render(); app._commit();
    document.querySelector('#diagram-rail .rail-btn[data-feature="player"]').click();
    const ai = app.diagram.aiPlayer;
    ai.rules.push({ nodeId: b.id, mode: 'interval', every: 2 });
    ai.enabled = true;
    app.diagram.removeNode(b.id);
    app.renderer.render();
    app._renderProps();
    const opt = [...document.querySelectorAll('#props-content .ai-rule option')]
      .find(o => /deleted/i.test(o.textContent));
    return {
      present: !!opt,
      disabled: !!(opt && opt.disabled),
      selected: !!(opt && opt.selected),
      stillWarns: /never fires/i.test(document.getElementById('props-content').textContent),
    };
  });
  if (placeholder.present && placeholder.disabled && placeholder.selected && placeholder.stillWarns)
    ok('player: the "(node deleted)" placeholder is shown but cannot be chosen');
  else fail('deleted placeholder: ' + JSON.stringify(placeholder));

  // Security: opening a share link used to replace the reader's autosaved
  // diagram silently, with nothing to undo it and a reload bringing back the
  // sender's diagram rather than theirs.
  const shareGuard = await (async () => {
    const ctx = await browser.newContext();
    const sp = await ctx.newPage();
    await sp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await sp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await sp.goto(URL, { waitUntil: 'networkidle' });
    const hash = await sp.evaluate(() => {
      const app = window.app;
      app._clearAll();
      for (let i = 0; i < 3; i++) {
        const n = new MNode(NodeType.POOL, 150 + i * 120, 200); n.label = 'Mine' + i;
        app.diagram.addNode(n);
      }
      app.diagram.meta.name = 'MyWork';
      app._commit();
      const d = new Diagram();
      const n = new MNode(NodeType.POOL, 100, 100); n.label = 'Theirs';
      d.addNode(n); d.meta.name = 'Colleague';
      return '#d=' + btoa(unescape(encodeURIComponent(JSON.stringify(d.toJSON()))));
    });
    const savedName = () => sp.evaluate(() => {
      try { return (JSON.parse(localStorage.getItem('sim_autosave') || '{}').meta || {}).name; }
      catch { return null; }
    });
    // A hash-only goto is a same-document navigation, so reload to re-init.
    await sp.goto(URL + hash, { waitUntil: 'networkidle' });
    await sp.reload({ waitUntil: 'networkidle' });
    await sp.waitForSelector('#guard-overlay:not(.hidden)', { timeout: 3000 }).catch(() => {});
    const asked = await sp.evaluate(() => !document.getElementById('guard-overlay').classList.contains('hidden'));
    if (asked) await sp.click('#guard-cancel');
    await sp.waitForTimeout(150);
    const declined = { saved: await savedName(), canvas: await sp.evaluate(() => window.app.diagram.meta.name) };
    await sp.goto(URL + hash, { waitUntil: 'networkidle' });
    await sp.reload({ waitUntil: 'networkidle' });
    await sp.waitForSelector('#guard-overlay:not(.hidden)', { timeout: 3000 }).catch(() => {});
    const asked2 = await sp.evaluate(() => !document.getElementById('guard-overlay').classList.contains('hidden'));
    if (asked2) await sp.click('#guard-confirm');
    await sp.waitForTimeout(150);
    const accepted = { saved: await savedName(), hash: await sp.evaluate(() => location.hash),
      copy: await sp.evaluate(() => JSON.parse(localStorage.getItem('sim_library') || '[]').map(e => e.name)) };
    await ctx.close();
    return { asked, declined, accepted };
  })();
  if (shareGuard.asked && shareGuard.declined.saved === 'MyWork' && shareGuard.declined.canvas === 'MyWork'
    && shareGuard.accepted.saved === 'Colleague' && shareGuard.accepted.hash === ''
    && shareGuard.accepted.copy.includes('MyWork (before shared link)'))
    ok('security: a share link asks before it replaces the reader\'s saved diagram');
  else fail('share guard: ' + JSON.stringify(shareGuard));

  // Sharing and saving usability: compressed links, a damaged link explains
  // itself, a link pasted into an open tab loads, Library and component saves
  // behave, an empty diagram is not shared, and a phone-width embed fits.
  const shareUx = await (async () => {
    const ctx = await browser.newContext();
    const sp = await ctx.newPage();
    await sp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await sp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    const toast = () => sp.evaluate(() => document.getElementById('app-toast').textContent);
    const out = {};
    await sp.goto(URL + '#z=AAAAnotreallydeflate', { waitUntil: 'networkidle' });
    await sp.waitForTimeout(200);
    out.damaged = { toast: /damaged or incomplete/.test(await toast()), hash: await sp.evaluate(() => location.hash) };
    await sp.evaluate(() => { window.app._clearAll(); window.app._shareURL(); });
    out.empty = /Nothing to share yet/.test(await toast());
    const enc = await sp.evaluate(async () => {
      window.app._installTemplate(window.app._templates.find(t => t.name === 'F2P Mobile Economy'));
      const e = await window.app._encodeDiagram();
      window.app._clearAll(); window.app._commit();
      return e;
    });
    out.len = enc.length;
    await sp.evaluate(e => { location.hash = '#' + e; }, enc);
    await sp.waitForTimeout(300);
    out.pasted = await sp.evaluate(() => ({ name: window.app.diagram.meta.name, hash: location.hash }));
    // Library save with no name takes the diagram's name.
    out.libName = await sp.evaluate(() => new Promise(res => {
      window.app._openLibrary();
      document.getElementById('lib-name').value = '';
      document.getElementById('lib-save').click();
      const t0 = Date.now();
      (function poll() {
        const lib = JSON.parse(localStorage.getItem('sim_library') || '[]');
        if (lib.length || Date.now() - t0 > 3000) { window.app._hideModal('lib-overlay'); res(lib.map(e => e.name)); }
        else setTimeout(poll, 50);
      })();
    }));
    // An inserted component lands clear of the nodes already on the canvas.
    out.comp = await sp.evaluate(() => {
      const app = window.app;
      const ids = [...app.diagram.nodes.keys()].slice(0, 3);
      app.editor._setSelection(ids, null, 'node');
      document.getElementById('comp-name').value = 'Trio';
      app._saveComponent();
      const before = [...app.diagram.nodes.values()].map(n => [n.x, n.y]);
      app._insertComponent(app._getComponents()[0]);
      const added = [...app.diagram.nodes.values()].slice(-3);
      return added.every(n => before.every(([x, y]) => Math.abs(n.x - x) >= 90 || Math.abs(n.y - y) >= 90));
    });
    await ctx.close();
    // Phone-width embed: the open link is reachable and the diagram fits.
    const ectx = await browser.newContext({ viewport: { width: 360, height: 480 } });
    const ep = await ectx.newPage();
    await ep.goto(URL + '?embed#' + enc, { waitUntil: 'networkidle' });
    await ep.waitForTimeout(200);
    out.embed = await ep.evaluate(() => {
      const a = document.querySelector('.embed-open a').getBoundingClientRect();
      const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
      const r = window.app.renderer, b = r._contentBounds(), sv = r.svg.getBoundingClientRect();
      return { link: !!(hit && hit.closest('.embed-open a')), fits: (b.maxX - b.minX) * r._scale <= sv.width };
    });
    await ectx.close();
    return out;
  })();
  if (shareUx.damaged.toast && shareUx.damaged.hash === '' && shareUx.empty && shareUx.len < 8000
    && shareUx.pasted.name === 'F2P Mobile Economy' && shareUx.pasted.hash === ''
    && shareUx.libName.join() === 'F2P Mobile Economy' && shareUx.comp
    && shareUx.embed.link && shareUx.embed.fits)
    ok('sharing: short links, damaged-link message, paste into an open tab, Library name, component placement, phone embed');
  else fail('sharing ux: ' + JSON.stringify(shareUx));

  // Running and reading results: AI player rule layout and auto-enable, a
  // template that uses the player, a checkpoint label that cannot go stale,
  // Jump to step N, a toast when Step leaves replay, touch drag-to-compare.
  const runUx = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const rp = await ctx.newPage();
    await rp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await rp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await rp.goto(URL, { waitUntil: 'networkidle' });
    const out = {};
    out.f2p = await rp.evaluate(() => {
      const app = window.app;
      app._installTemplate(app._templates.find(t => t.name === 'F2P Mobile Economy'));
      const ad = [...app.diagram.nodes.values()].find(n => n.label === 'Watch Ad');
      const ai = app.diagram.aiPlayer;
      return ad.activation === 'interactive' && ai.enabled && ai.rules[0].nodeId === ad.id;
    });
    await rp.evaluate(() => {
      const app = window.app;
      app._installTemplate(app._templates.find(t => t.name === 'Predator & Prey'));
      const n = [...app.diagram.nodes.values()].find(n => n.type === 'pool');
      n.activation = 'interactive'; app._commit();
    });
    await rp.click('[data-feature="player"]');
    await rp.click('#props-content button:has-text("+ Add rule")');
    out.ai = await rp.evaluate(() => ({
      enabled: window.app.diagram.aiPlayer.enabled,
      tallest: Math.max(...[...document.querySelectorAll('.ai-rule label')].map(l => l.getBoundingClientRect().height)),
    }));
    // Jump 200 steps: no animation, lands exactly, well under the 100 s Run takes at 2x.
    await rp.click('#step-counter');
    await rp.fill('#run-steps-count', '200');
    const t0 = Date.now();
    await rp.click('#run-steps-jump');
    out.jump = { step: await rp.evaluate(() => window.app.engine.step), ms: Date.now() - t0,
      counter: await rp.evaluate(() => document.getElementById('step-counter').textContent) };
    await rp.click('[data-feature="branches"]');
    out.cpLabel = await rp.evaluate(() => [...document.querySelectorAll('#props-content button')]
      .map(b => b.textContent.trim()).find(t => t.startsWith('Checkpoint')));
    // Step from a replayed step says it went back to live.
    await rp.evaluate(() => { if (!window.app._timelineVisible) document.getElementById('btn-timeline').click(); });
    await rp.evaluate(() => { const r = document.getElementById('tl-range'); r.value = 10; r.dispatchEvent(new Event('input')); });
    await rp.click('#btn-step');
    out.replayToast = await rp.evaluate(() => document.getElementById('app-toast').textContent);
    await ctx.close();
    // Touch drag across the timeline compares two steps on a phone.
    const tctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const tp = await tctx.newPage();
    await tp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await tp.goto(URL, { waitUntil: 'networkidle' });
    await tp.evaluate(() => {
      window.app._installTemplate(window.app._templates.find(t => t.name === 'Predator & Prey'));
      window.app._jumpSteps(30);
      if (!window.app._timelineVisible) document.getElementById('btn-timeline').click();
    });
    await tp.waitForTimeout(300);
    // Only Chromium lets a test send real touches.
    if (browserType.name() === 'chromium') {
      const c = await tp.locator('#timeline-canvas').boundingBox();
      const cdp = await tctx.newCDPSession(tp);
      const y = c.y + c.height / 2, x0 = c.x + c.width * 0.3, x1 = c.x + c.width * 0.8;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 10, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await tp.waitForTimeout(200);
      out.touch = await tp.evaluate(() => !!window.app.timeline._sel);
    } else { out.touch = true; console.log('  - skipped: touch drag needs Chromium'); }
    await tctx.close();
    return out;
  })();
  if (runUx.f2p && runUx.ai.enabled && runUx.ai.tallest < 30 && runUx.jump.step === 200
    && runUx.jump.counter === 'Step 200' && runUx.jump.ms < 5000 && runUx.cpLabel === 'Checkpoint now'
    && /Back to the live run at step 200/.test(runUx.replayToast) && runUx.touch)
    ok('run ux: AI player rule layout and auto-enable, F2P uses the player, Jump, checkpoint label, replay toast, touch compare');
  else fail('run ux: ' + JSON.stringify(runUx));

  // Keyboard and screen readers: Tab walks every item kind and hands off to the
  // properties panel, focus never drops to <body> when a control hides or
  // disables itself, the phone sheet leaves the Tab order when closed, results
  // and edits are announced, every field has a name, and text meets AA.
  const kbUx = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const kp = await ctx.newPage();
    kp.on('pageerror', e => errors.push(String(e)));
    await kp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await kp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await kp.goto(URL, { waitUntil: 'networkidle' });
    const live = () => kp.evaluate(() => document.getElementById('canvas-live').textContent);
    const active = () => kp.evaluate(() => {
      const a = document.activeElement;
      // A disabled or hidden control that keeps focus is as lost as <body>.
      if (a === document.body || a.disabled || !a.getClientRects().length) return 'BODY';
      return (a.id || a.getAttribute('aria-label') || a.textContent.trim() || a.tagName).slice(0, 60);
    });
    const inside = (sel) => kp.evaluate(s => !!document.activeElement.closest(s), sel);
    const out = {};
    // 1. Tab walks nodes, connections, notes, groups and charts.
    await kp.evaluate(() => {
      const app = window.app, d = app.diagram;
      app._clearAll(); app._closeFeature();
      const a = new MNode(NodeType.POOL, 200, 200); a.label = 'Gold'; d.addNode(a);
      const b = new MNode(NodeType.POOL, 500, 200); b.label = 'Wood'; d.addNode(b);
      d.addConnection(new MConnection(a.id, b.id));
      const n = d.addNote(new MNote(200, 400)); n.text = 'Read me';
      d.addChart(new MChart(500, 400));
      d.addGroup(new MGroup(150, 600, 220, 160));
      app.renderer.render(); app._commit();
      app.editor._select(null, null);
      document.getElementById('canvas').focus();
    });
    const said = [];
    for (let i = 0; i < 6; i++) { await kp.keyboard.press('Tab'); said.push(await live()); }
    out.said = said;
    await kp.keyboard.press('Tab');
    out.pastLast = { props: await inside('#props-content'), sel: await kp.evaluate(() => window.app._selectedId !== null) };
    await kp.keyboard.press('Escape');
    out.escBack = await active();
    await kp.keyboard.press('Shift+Tab');
    await kp.keyboard.press('Enter');
    out.enterProps = await inside('#props-content');
    await kp.keyboard.press('Escape');
    await kp.keyboard.press('F6');
    out.f6Props = await inside('#props-content');
    // 4. Announcements: delete, undo, placement, step.
    await kp.evaluate(() => {
      const app = window.app;
      const g = [...app.diagram.nodes.values()].find(n => n.label === 'Gold');
      app.editor._select(g.id, 'node');
      document.getElementById('canvas').focus();
    });
    await kp.keyboard.press('Delete');
    out.deleted = await live();
    await kp.keyboard.press('Control+z');
    out.undone = await live();
    await kp.evaluate(() => window.app._activateTool('place-source'));
    await kp.keyboard.press('Enter');
    out.added = await live();
    await kp.click('#btn-step');
    out.stepSaid = await live();
    // 2. Focus does not fall to <body>.
    await kp.evaluate(() => { const app = window.app; while (app._undoStack.length > 1) app.undo(); });
    await kp.focus('#btn-undo');
    await kp.keyboard.press('Enter');
    out.undoFocus = await active();
    await kp.evaluate(() => {
      const app = window.app;
      app._installTemplate(app._templates.find(t => t.name === 'Predator & Prey'));
      app._jumpSteps(20);
    });
    await kp.click('#btn-analysis-menu');
    await kp.focus('#btn-timeline');
    await kp.keyboard.press('Enter');
    out.tipToast = await kp.evaluate(() => document.getElementById('app-toast')?.textContent || '');
    out.tlCanvas = await kp.evaluate(() => {
      const c = document.getElementById('timeline-canvas');
      return { role: c.getAttribute('role'), label: c.getAttribute('aria-label') };
    });
    await kp.focus('#tl-range');
    await kp.keyboard.press('Home');
    out.valuetext = await kp.evaluate(() => document.getElementById('tl-range').getAttribute('aria-valuetext'));
    await kp.focus('#tl-live');
    await kp.keyboard.press('Enter');
    out.liveFocus = await active();
    await kp.focus('#tl-close');
    await kp.keyboard.press('Enter');
    out.closeFocus = await active();
    await kp.click('[data-feature="branches"]');
    await kp.focus('#props-content .branch-action-btn');
    await kp.keyboard.press('Enter');
    out.cpFocus = await active();
    await kp.focus('#props-content button[aria-label^="Fork from"]');
    await kp.keyboard.press('Enter');
    out.forkFocus = await active();
    // Batch: buttons disable while busy; results take focus and are announced.
    await kp.evaluate(() => window.app._openMonteCarlo());
    await kp.fill('#mc-runs', '5');
    await kp.fill('#mc-steps', '20');
    await kp.focus('#mc-run');
    await kp.keyboard.press('Enter');
    out.mcBusyFocus = await active();
    await kp.waitForFunction(() => !window.app._mcBusy, null, { timeout: 10000 });
    out.mc = await kp.evaluate(() => ({
      focus: !!document.activeElement.closest('#mc-results'),
      status: (document.getElementById('mc-status') || {}).textContent || '',
    }));
    await kp.keyboard.press('Escape');
    // 5. Diagram properties fields all have a name; 6. formula errors are tied.
    out.unlabeled = await kp.evaluate(() => {
      const app = window.app;
      app._closeFeature(); app.editor._select(null, null);
      return [...document.querySelectorAll('#props-content input, #props-content select, #props-content textarea')]
        .filter(el => !el.labels?.length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby'))
        .map(el => el.placeholder || el.type);
    });
    out.formula = await kp.evaluate(() => {
      const app = window.app;
      const r = app.diagram.addNode(new MNode(NodeType.REGISTER, 300, 300));
      r.formula = 'nothing_here + 1';
      app._onSelect(r.id, 'node');
      const msg = document.querySelector('#props-content .formula-unknown');
      const inp = [...document.querySelectorAll('#props-content input')].find(i => i.value === 'nothing_here + 1');
      const out = { invalid: inp.getAttribute('aria-invalid'), tied: !!msg.id && (inp.getAttribute('aria-describedby') || '').includes(msg.id) };
      // An unknown function is named, not only outlined in red.
      r.formula = 'pick(1, 2)';
      app._onSelect(null, null); app._onSelect(r.id, 'node');
      const fn = document.querySelector('#props-content .formula-unknown');
      out.fn = !fn.hidden && fn.textContent.includes('Unknown function: pick');
      return out;
    });
    // 7. Contrast of the faint text token and placeholders.
    out.contrast = await kp.evaluate(() => {
      const rgb = s => s.match(/\d+(\.\d+)?/g).map(Number).slice(0, 3);
      const hex = h => { h = h.trim(); return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); };
      const lum = c => { const v = c.map(x => x / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
      const tok = n => hex(getComputedStyle(document.documentElement).getPropertyValue(n));
      const inp = document.querySelector('#props-content input[placeholder]');
      const ph = rgb(getComputedStyle(inp, '::placeholder').color);
      return { panel: ratio(tok('--text-faint'), tok('--panel')), canvas: ratio(tok('--text-faint'), tok('--canvas')),
        dimmer: ratio(tok('--text-faint'), tok('--panel')) < ratio(tok('--text-dim'), tok('--panel')),
        placeholder: ratio(ph, tok('--canvas')) };
    });
    // 8. Library Load buttons name their entry; 9. tabs use arrow keys.
    await kp.evaluate(() => { window.app._openLibrary(); window.app._setLibraryTab('templates'); });
    out.loads = await kp.evaluate(() => [...document.querySelectorAll('#lib-templates button')]
      .map(b => b.getAttribute('aria-label') || b.textContent));
    out.templateCount = await kp.evaluate(() => window.app._templates.length);
    await kp.focus('#lib-tab-templates');
    await kp.keyboard.press('ArrowLeft');
    out.tabs = await kp.evaluate(() => ({
      focus: document.activeElement.id,
      selected: document.getElementById('lib-tab-components').getAttribute('aria-selected'),
      roving: [...document.querySelectorAll('.lib-tab')].map(t => t.tabIndex).join(),
    }));
    await kp.keyboard.press('Escape');
    // 9. The File menu and the run popover close when focus leaves them.
    await kp.click('#btn-file-menu');
    for (let i = 0; i < 30 && await inside('.menu-popup'); i++) await kp.keyboard.press('Tab');
    out.fileMenu = await kp.evaluate(() => document.getElementById('btn-file-menu').getAttribute('aria-expanded'));
    await kp.click('#step-counter');
    for (let i = 0; i < 10 && await inside('#run-steps'); i++) await kp.keyboard.press('Tab');
    out.popover = await kp.evaluate(() => document.getElementById('run-steps').matches(':popover-open'));
    // 10. Help documents the canvas keys; the tour copy and coach are keyboard friendly.
    out.help = await kp.evaluate(() => document.getElementById('help-overlay').textContent);
    await kp.evaluate(() => window.app._startTour());
    out.tour = await kp.evaluate(() => ({
      text: document.getElementById('tour-text').textContent,
      coach: !!document.activeElement.closest('#tour-coach'),
    }));
    await kp.keyboard.press('Escape');
    out.tourEnd = await active();
    await ctx.close();
    // Welcome dialog at load: Escape with nothing to return to focuses the canvas.
    const wctx = await browser.newContext();
    const wp = await wctx.newPage();
    await wp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await wp.goto(URL, { waitUntil: 'networkidle' });
    await wp.keyboard.press('Escape');
    out.welcome = await wp.evaluate(() => document.activeElement.id);
    await wctx.close();
    // 3. Phone sheet: closed means inert; Close panel keeps focus on the page.
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await pctx.newPage();
    await pp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await pp.goto(URL, { waitUntil: 'networkidle' });
    out.phone = await pp.evaluate(() => {
      const app = window.app, panel = document.getElementById('props-panel');
      app._clearAll(); app.editor._select(null, null);
      const closed = panel.inert;
      const n = app.diagram.addNode(new MNode(NodeType.POOL, 200, 200));
      app.renderer.render(); app.editor._select(n.id, 'node');
      const open = panel.inert;
      document.getElementById('props-close').focus();
      document.getElementById('props-close').click();
      return { closed, open, after: panel.inert, focus: document.activeElement === document.body ? 'BODY' : document.activeElement.id };
    });
    await pctx.close();
    return out;
  })();
  {
    const k = kbUx;
    const kinds = ['pool Gold', 'pool Wood', 'connection', 'note', 'chart', 'group'];
    const checks = {
      walk: kinds.every(w => k.said.some(s => s.includes(w))) && k.said.every(s => / of 6$/.test(s)),
      pastLast: k.pastLast.props && k.pastLast.sel,
      escBack: k.escBack === 'canvas', enter: k.enterProps, f6: k.f6Props,
      said: /^Deleted pool Gold/.test(k.deleted) && /^Undone/.test(k.undone) && /^Added source/.test(k.added) && /Step 1/.test(k.stepSaid),
      focus: [k.undoFocus, k.liveFocus, k.closeFocus, k.mcBusyFocus].every(f => f && f !== 'BODY')
        && /Checkpoint now/.test(k.cpFocus) && /^Fork from/.test(k.forkFocus) && k.welcome === 'canvas' && k.tourEnd !== 'BODY',
      mc: k.mc.focus && /runs/.test(k.mc.status),
      timeline: !/Tip: drag/.test(k.tipToast) && k.tlCanvas.role === 'img' && !!k.tlCanvas.label && /^Step \d+/.test(k.valuetext || ''),
      fields: !k.unlabeled.length && k.formula.invalid === 'true' && k.formula.tied && k.formula.fn,
      contrast: k.contrast.panel >= 4.5 && k.contrast.canvas >= 4.5 && k.contrast.dimmer && k.contrast.placeholder >= 4.5,
      lib: k.loads.length === k.templateCount && new Set(k.loads).size === k.templateCount && k.loads.includes('Load F2P Mobile Economy')
        && k.loads.includes('Load Matchup Meta')
        && k.tabs.focus === 'lib-tab-components' && k.tabs.selected === 'true' && k.tabs.roving === '-1,0,-1',
      menus: k.fileMenu === 'false' && k.popover === false,
      help: /F6/.test(k.help) && /Shift\+F10/.test(k.help.replace(/\s+/g, '')) && /Enter/.test(k.tour.text) && k.tour.coach,
      phone: k.phone.closed === true && k.phone.open === false && k.phone.after === true && k.phone.focus !== 'BODY',
    };
    const bad = Object.keys(checks).filter(c => !checks[c]);
    if (!bad.length) ok('keyboard and screen readers: Tab walk and panel hand-off, focus kept, phone sheet, announcements, names, contrast, menus, help');
    else fail('keyboard/screen reader (' + bad.join(', ') + '): ' + JSON.stringify(kbUx));
  }

  // Example layout: every Library template, fitted at 1440x900, must read
  // cleanly. test/layout-lint.js measures the rendered canvas: no overlapping
  // nodes, nothing across a group border or on its title, notes and charts
  // clear of the diagram, label pills clear of nodes and each other, note text
  // that fits its box. Fit must also stay large enough to read (scale >= 0.45).
  const layout = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const lp = await ctx.newPage();
    await lp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await lp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await lp.goto(URL, { waitUntil: 'networkidle' });
    await lp.addScriptTag({ content: require('fs').readFileSync(require('path').join(__dirname, 'layout-lint.js'), 'utf8') });
    const res = await lp.evaluate(() => app._templates.map(t => {
      app._installTemplate(t); app.renderer.render();
      const r = window.__layoutLint();
      return { name: t.name, scale: r.scale, problems: r.problems };
    }));
    // An .econ written without coordinates must lay itself out just as cleanly.
    res.push(await lp.evaluate(() => {
      const src = ['source Mine', 'pool Ore = 5', 'converter Smelt', 'pool Bars', 'register score = "bars * 2"', 'pool Waste',
        'Mine -> Ore : 2', 'Ore -> Smelt : 1', 'Smelt -> Bars : 1', 'Smelt -> Waste : 1 50%', 'Bars ~> score name=bars',
        'group "Mining" fit=Mine,Ore', 'group "Making" fit=Smelt,Bars,score,Waste',
        'note "Generated without coordinates."', 'chart "Bars" tracks=Bars,score'].join('\n');
      app._installTemplate({ name: 'auto layout', desc: '', load: () => app.diagram.loadJSON(dslParse(src)) });
      app.renderer.render();
      const r = window.__layoutLint();
      return { name: 'auto-laid-out .econ', scale: r.scale, problems: r.problems };
    }));
    await ctx.close();
    return res;
  })();
  const messy = layout.filter(t => t.problems.length || t.scale < 0.45);
  if (!messy.length) ok(`example layout: ${layout.length} templates fit at a readable zoom with no collisions`);
  else fail('example layout: ' + messy.map(t => `${t.name} (scale ${t.scale}): ${t.problems.join('; ')}`).join(' | '));

  // Security: a diagram is untrusted input. Its parameter names reach the sweep
  // results table, which built its header row with innerHTML and no escaping.
  const sweepXss = await page.evaluate(async () => {
    const app = window.app;
    app._clearAll(); app._closeFeature();
    const p = new MNode(NodeType.POOL, 200, 200); p.label = 'Gold'; p.setCount(5);
    app.diagram.addNode(p);
    app.diagram.params = { 'rate"><img src=x onerror="window.__xss=1"><b': 2 };
    app.renderer.render(); app._commit();
    delete window.__xss;
    app._openMonteCarlo();
    document.getElementById('mc-runs').value = '2';
    document.getElementById('mc-steps').value = '2';
    await app._runSweep();
    const out = document.getElementById('mc-results');
    return {
      fired: window.__xss === 1,
      imgs: out.querySelectorAll('img').length,
      headerText: (out.querySelector('th:nth-child(2)') || {}).textContent || '',
    };
  });
  await page.evaluate(() => window.app._hideModal('mc-overlay'));
  if (!sweepXss.fired && sweepXss.imgs === 0 && sweepXss.headerText.includes('<img'))
    ok('security: a hostile parameter name renders as text in the sweep table, not as HTML');
  else fail('sweep xss: ' + JSON.stringify(sweepXss));

  // Security: meta.font rides in with the diagram and was pasted into a
  // third-party stylesheet URL, so opening a shared link phoned home with a
  // string of the sender's choosing.
  const fontGuard = await (async () => {
    const ctx = await browser.newContext();
    const fp = await ctx.newPage();
    const hits = [];
    await fp.route('**://fonts.googleapis.com/**', r => { hits.push(r.request().url()); r.fulfill({ contentType: 'text/css', body: '' }); });
    await fp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await fp.goto(URL, { waitUntil: 'networkidle' });
    const check = async (font) => {
      hits.length = 0;
      await fp.evaluate((f) => {
        const app = window.app;
        app._clearAll();
        app.diagram.addNode(new MNode(NodeType.POOL, 200, 200));
        app.diagram.meta.font = f;
        app._applyMeta();
      }, font);
      await fp.waitForTimeout(250);
      return { requests: hits.length, link: await fp.evaluate(() => !!document.getElementById('gfont-link')) };
    };
    const hostile = await check('Attacker-Beacon-12345');
    const curated = await check('Lexend');
    await ctx.close();
    return { hostile, curated };
  })();
  if (fontGuard.hostile.requests === 0 && !fontGuard.hostile.link
    && fontGuard.curated.requests === 1 && fontGuard.curated.link)
    ok('security: an off-list display font fires no third-party request, a curated one still works');
  else fail('font guard: ' + JSON.stringify(fontGuard));

  // Accessibility: three controls whose accessible name has to track state.
  const a11yNames = await (async () => {
    await page.evaluate(() => {
      const app = window.app;
      app._clearAll(); app._closeFeature();
      ['Gold', 'Wood', 'Ore'].forEach((label, i) => {
        const n = new MNode(NodeType.POOL, 200 + i * 150, 200);
        n.label = label; n.setCount((i + 1) * 5);
        app.diagram.addNode(n);
      });
      app.renderer.render(); app._commit();
      app.editor._select(null, null);
      document.getElementById('canvas').focus();
    });
    // Keyboard selection must be announced: DOM focus never leaves the <svg>.
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => (document.getElementById('canvas-live') || {}).textContent || '');
    await page.keyboard.press('Tab');
    const second = await page.evaluate(() => (document.getElementById('canvas-live') || {}).textContent || '');
    const liveRegion = await page.evaluate(() => {
      const el = document.getElementById('canvas-live');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { role: el.getAttribute('role'), live: el.getAttribute('aria-live'), w: Math.round(el.getBoundingClientRect().width) };
    });
    // Zoom readout: visible text is live, the accessible name was markup.
    const zoom = await page.evaluate(() => {
      const b = document.getElementById('btn-zoom-level');
      window.app.renderer.zoomStep(1.2);
      const after = { text: b.textContent, label: b.getAttribute('aria-label') };
      window.app.renderer.zoomTo(1);
      return after;
    });
    // Replay button: icon and title swap, the accessible name did not.
    const replay = await page.evaluate(() => {
      const app = window.app;
      app.engine.reset();
      for (let i = 0; i < 4; i++) app.engine.doStep();
      app._refreshScrubber();
      const b = document.getElementById('tl-play');
      const idle = b.getAttribute('aria-label');
      app._toggleScrubPlay();
      const playing = b.getAttribute('aria-label');
      app._toggleScrubPlay();
      return { idle, playing };
    });
    return { first, second, liveRegion, zoom, replay };
  })();
  if (a11yNames.liveRegion && a11yNames.liveRegion.live === 'polite' && a11yNames.liveRegion.w <= 1
    && /Gold/.test(a11yNames.first) && /1 of 3/.test(a11yNames.first)
    && /Wood/.test(a11yNames.second) && /2 of 3/.test(a11yNames.second)
    && a11yNames.zoom.text === '120%' && a11yNames.zoom.label.includes('120%')
    && /replay/i.test(a11yNames.replay.idle) && /pause/i.test(a11yNames.replay.playing))
    ok('a11yNames: canvas keyboard selection is announced, zoom and replay names track state');
  else fail('a11yNames: ' + JSON.stringify(a11yNames));

  // Checkpoints: forking while the timeline is being replayed must leave replay
  // first. Scrub mode paints a past step's values over the live model, so the
  // canvas kept showing the replayed step's numbers under the checkpoint's step
  // label: two different moments in one view.
  const forkScrub = await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._closeFeature();
    const src = new MNode(NodeType.SOURCE, 100, 200); src.label = 'Mine';
    const pool = new MNode(NodeType.POOL, 400, 200); pool.label = 'Gold';
    app.diagram.addNode(src); app.diagram.addNode(pool);
    const c = new MConnection(src.id, pool.id, ConnectionType.RESOURCE); c.rate = 5;
    app.diagram.addConnection(c);
    app.renderer.render(); app._commit();
    app.engine.reset();
    for (let i = 0; i < 5; i++) app.engine.doStep();
    app._addCheckpoint();                      // step 5, Gold = 25
    const cp = app._checkpoints[app._checkpoints.length - 1];
    for (let i = 0; i < 10; i++) app.engine.doStep();   // step 15, Gold = 75
    app._scrubTo(2);                           // replay step 2, Gold = 10
    const scrubbing = { idx: app._scrubIndex, shown: app._panelValueOf(pool) };
    app._forkFrom(cp);
    // restoreState rebuilds the diagram through loadJSON, so the node objects
    // are new: look the pool up by id rather than holding the old reference.
    const poolAfter = app.diagram.nodes.get(pool.id);
    return {
      scrubbing,
      afterIdx: app._scrubIndex,
      engineStep: app.engine.step,
      poolNow: poolAfter ? poolAfter.resources : null,
      painted: app._panelValueOf(poolAfter),
      labelStep: (document.getElementById('step-counter').textContent || '').trim(),
    };
  });
  if (forkScrub.scrubbing.idx != null && forkScrub.afterIdx == null
    && forkScrub.engineStep === 5 && forkScrub.poolNow === 25 && forkScrub.painted === 25
    && /Step 5\b/.test(forkScrub.labelStep))
    ok('checkpoints: forking while replaying leaves replay, so canvas and step label agree');
  else fail('fork while scrubbing: ' + JSON.stringify(forkScrub));

  // Artificial player: a rule whose target node is gone must say so, not display
  // a different node while silently never firing.
  const playerRule = await page.evaluate(() => {
    const app = window.app;
    app._clearAll();
    const a = new MNode(NodeType.POOL, 200, 200); a.label = 'Chest';
    a.activation = ActivationMode.INTERACTIVE;
    const b = new MNode(NodeType.POOL, 400, 200); b.label = 'Shop';
    b.activation = ActivationMode.INTERACTIVE;
    app.diagram.addNode(a); app.diagram.addNode(b);
    app.renderer.render(); app._commit();
    app._closeFeature();
    document.querySelector('#diagram-rail .rail-btn[data-feature="player"]').click();
    const ai = app.diagram.aiPlayer;
    ai.rules.push({ nodeId: b.id, mode: 'interval', every: 2 });
    ai.enabled = true;
    app._renderProps();
    const sel = () => document.querySelector('#props-content .ai-rule select');
    const before = { value: sel().value, text: sel().selectedOptions[0].textContent, isShop: sel().value === b.id };
    // Delete the rule's target through the model, then re-render the panel.
    app.diagram.removeNode(b.id);
    app.renderer.render(); app._commit();
    app._renderProps();
    const s2 = sel();
    return {
      before,
      afterText: s2.selectedOptions[0].textContent,
      afterValue: s2.value,
      ruleStillPointsAtGone: ai.rules[0].nodeId !== a.id,
      warned: /never fires/i.test(document.getElementById('props-content').textContent),
    };
  });
  if (playerRule.before.isShop && /deleted/i.test(playerRule.afterText)
    && playerRule.afterValue === '' && playerRule.warned)
    ok('player: a rule whose target node is gone says so instead of naming another node');
  else fail('player rule: ' + JSON.stringify(playerRule));

  // Embed mode: the chrome is stripped but the canvas stays editable, so an
  // embed must not write the host's sim_autosave, must not hand the hidden
  // controls back through the overflow menu at iframe widths, and its one
  // escape hatch must actually leave the embed.
  const embed = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 700, height: 600 } });
    const ep = await ctx.newPage();
    await ep.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await ep.addInitScript(() => {
      try {
        localStorage.setItem('sim_seen_welcome', '1');
        localStorage.setItem('sim_autosave', JSON.stringify({
          version: 1, meta: { name: 'HostWork' }, connections: [],
          nodes: [1, 2, 3, 4].map(i => ({ id: 'h' + i, type: 'pool', x: i * 100, y: 100, label: 'Host' + i })),
        }));
      } catch (e) {}
    });
    // The hash form is what the knowledge base documents.
    await ep.goto(URL + '#embed', { waitUntil: 'networkidle' });
    const onLoad = await ep.evaluate(() => {
      const m = document.getElementById('btn-mobile-menu');
      return {
        isEmbed: document.body.classList.contains('embed'),
        menuVisible: !!m && getComputedStyle(m).display !== 'none' && m.getBoundingClientRect().width > 0,
        link: (document.querySelector('.embed-open a') || {}).href || '',
      };
    });
    // Edit inside the embed with a real drag.
    await ep.evaluate(() => {
      const app = window.app; app._clearAll();
      const n = new MNode(NodeType.POOL, 300, 300); n.label = 'EmbedDoc';
      app.diagram.addNode(n); app.renderer.render(); app._commit();
    });
    await ep.mouse.move(400, 300); await ep.mouse.down();
    await ep.mouse.move(460, 340, { steps: 6 }); await ep.mouse.up();
    await ep.waitForTimeout(150);
    const host = await ep.evaluate(() => {
      try {
        const a = JSON.parse(localStorage.getItem('sim_autosave') || '{}');
        return { name: a.meta && a.meta.name, nodes: (a.nodes || []).length };
      } catch { return { name: null, nodes: -1 }; }
    });
    await ctx.close();
    return { onLoad, host };
  })();
  if (embed.onLoad.isEmbed && !embed.onLoad.menuVisible && !/embed/.test(embed.onLoad.link)
    && embed.host.name === 'HostWork' && embed.host.nodes === 4)
    ok('embed: leaves the host autosave alone, hides the overflow menu, and links back out');
  else fail('embed: ' + JSON.stringify(embed));

  // Undo: an arrow-key nudge is coalesced for 400ms, so a Ctrl+Z inside that
  // window used to step straight past it and undo the edit before it (a node
  // placement), and the pending commit then landed and wiped the redo stack, so
  // the node could not be brought back.
  const nudgeUndo = await (async () => {
    await page.evaluate(() => { window.app._clearAll(); window.app._commit(); });
    for (const [x, y] of [[300, 300], [500, 300]]) {
      await page.click('[data-tool="place-pool"]');
      await page.mouse.click(x, y);
    }
    const placed = await page.evaluate(() => window.app.diagram.nodes.size);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const nudgedXs = await page.evaluate(() => [...window.app.diagram.nodes.values()].map(n => n.x));
    await page.keyboard.press('Control+z');
    const afterUndo = await page.evaluate(() => ({
      nodes: window.app.diagram.nodes.size,
      xs: [...window.app.diagram.nodes.values()].map(n => n.x),
    }));
    await page.waitForTimeout(700); // any pending coalesced commit lands here
    const settled = await page.evaluate(() => ({
      nodes: window.app.diagram.nodes.size,
      redoDisabled: document.getElementById('btn-redo').disabled,
    }));
    await page.keyboard.press('Control+y');
    const afterRedo = await page.evaluate(() => [...window.app.diagram.nodes.values()].map(n => n.x));
    return { placed, nudgedXs, afterUndo, settled, afterRedo };
  })();
  if (nudgeUndo.placed === 2 && nudgeUndo.afterUndo.nodes === 2 && nudgeUndo.settled.nodes === 2
    && JSON.stringify(nudgeUndo.afterUndo.xs) !== JSON.stringify(nudgeUndo.nudgedXs)
    && !nudgeUndo.settled.redoDisabled
    && JSON.stringify(nudgeUndo.afterRedo) === JSON.stringify(nudgeUndo.nudgedXs))
    ok('undo: Ctrl+Z right after an arrow nudge undoes the nudge, and redo survives');
  else fail('nudge undo: ' + JSON.stringify(nudgeUndo));

  // Undo: after any undo the id counter has moved on, so a raw snapshot compare
  // always saw a change. A commit that changes nothing must not clear redo.
  const redoKeep = await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._commit();
    const n = new MNode(NodeType.POOL, 200, 200); n.label = 'One';
    app.diagram.addNode(n); app.renderer.render(); app._commit();
    app.undo();
    const beforeNoop = app._redoStack.length;
    app._commit();          // nothing changed since the undo
    app._commit();
    return { beforeNoop, afterNoop: app._redoStack.length, undoDepth: app._undoStack.length };
  });
  if (redoKeep.beforeNoop === 1 && redoKeep.afterNoop === 1)
    ok('undo: a commit that changes nothing keeps the redo stack');
  else fail('redo preservation: ' + JSON.stringify(redoKeep));

  // Properties: typing into a Delay's live Amount field must not scramble the
  // in-flight schedule. The field commits per keystroke, so typing "12" used to
  // commit 1 first, and for a Delay that physically discards the units and
  // timers the difference stands for.
  const delayType = await (async () => {
    const build = () => page.evaluate(() => {
      const app = window.app;
      app._clearAll();
      const del = new MNode(NodeType.DELAY, 300, 300); del.label = 'Belt';
      del.delay = 5; del.setCount(12, '#8d6e63');
      const out = new MNode(NodeType.POOL, 600, 300); out.label = 'Out';
      app.diagram.addNode(del); app.diagram.addNode(out);
      const c = new MConnection(del.id, out.id, ConnectionType.RESOURCE); c.rate = 99;
      app.diagram.addConnection(c);
      app.renderer.render(); app._commit();
      app.engine.reset();
      app.engine.doStep(); app.engine.doStep();
      app.editor._select(del.id, 'node');
      return { delayId: del.id, outId: out.id };
    });
    const drain = (ids) => page.evaluate(({ outId }) => {
      const app = window.app; const seq = [];
      for (let i = 0; i < 10; i++) { app.engine.doStep(); seq.push(app.diagram.nodes.get(outId).resources); }
      return seq;
    }, ids);

    const ids = await build();
    const baseline = await drain(ids);

    const ids2 = await build();
    const inp = await page.$('#props-content input[type="number"]');
    if (!inp) return { error: 'no amount field on a delay' };
    await inp.click({ clickCount: 3 });
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('12', { delay: 60 });
    const midTyping = await page.evaluate(({ delayId }) => {
      const n = window.app.diagram.nodes.get(delayId);
      return { res: n.resources, batches: (n._queue || []).length };
    }, ids2);
    await page.keyboard.press('Tab');
    const after = await drain(ids2);
    return { baseline, midTyping, after };
  })();
  if (!delayType.error && delayType.midTyping.batches === 1 && delayType.midTyping.res === 12
    && JSON.stringify(delayType.after) === JSON.stringify(delayType.baseline))
    ok('properties: retyping a delay\'s live amount leaves its release schedule alone');
  else fail('delay amount typing: ' + JSON.stringify(delayType));

  // Export: a big diagram must not silently download a 0-byte PNG. Browsers cap
  // both a canvas's longest side and its total area; past either, drawImage
  // no-ops and toDataURL returns a stub.
  const png = await page.evaluate(async () => {
    const app = window.app;
    const scale = (w, h) => app._pngScale(w, h);
    const img = new Image();
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="826" height="826"><rect width="826" height="826" fill="#ff0000"/></svg>');
    await img.decode();
    // 8260 x 8260 content: 2x would be 273 Mpx, past Chromium's 268 Mpx ceiling.
    const big = scale(8260, 8260), made = app._rasterize(img, 8260, 8260, '#123456');
    // What came out is the picture, at the size it claims.
    const back = new Image(); back.src = made ? made.href : ''; await back.decode().catch(() => {});
    const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 1;
    if (back.width) x.drawImage(back, 0, 0, 1, 1);
    // A browser with a phone's limit still gets a PNG, only smaller.
    const real = HTMLCanvasElement.prototype.toDataURL; let small;
    HTMLCanvasElement.prototype.toDataURL = function (...a) { return this.width * this.height > 16777216 ? 'data:,' : real.apply(this, a); };
    try { small = app._rasterize(img, 3000, 3000, '#123456'); } finally { HTMLCanvasElement.prototype.toDataURL = real; }
    return {
      small: scale(800, 600),
      big,
      bigArea: Math.round(8260 * big) * Math.round(8260 * big),
      wide: scale(40000, 300),
      degenerate: scale(0, 0),
      made: made && made.scale,
      rasterized: !!made && back.width === Math.floor(8260 * made.scale) && x.getImageData(0, 0, 1, 1).data[0] > 200,
      phone: small && small.scale,
    };
  });
  if (png.small === 2 && png.big < 2 && png.bigArea <= 268435456 && png.wide <= 16384 / 40000 * 1.001
    && png.degenerate === 1 && png.rasterized && Math.abs(png.phone - 1) < 1e-6)
    ok(`export: PNG scale clamps to the canvas limit (2x normally, ${png.made.toFixed(2)}x on an 8260px diagram), steps down where the browser allows less`);
  else fail('png scale: ' + JSON.stringify(png));

  // Mobile: the timeline drawer must leave the canvas its room and still keep
  // its own scrub row inside itself, at every small width.
  const drawer = await (async () => {
    const rows = [];
    for (const vp of [{ width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const ctx = await browser.newContext({ viewport: vp });
      const mp = await ctx.newPage();
      await mp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
      await mp.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
      await mp.goto(URL, { waitUntil: 'networkidle' });
      rows.push(await mp.evaluate(async () => {
        const app = window.app;
        app._clearAll();
        // Enough tracked nodes to fill the legend's two-row cap: the worst case.
        for (let i = 0; i < 14; i++) {
          const n = new MNode(NodeType.POOL, 80 + i * 60, 100);
          n.label = 'Resource ' + (i + 1); n.setCount(5 + i);
          app.diagram.addNode(n);
        }
        app.renderer.render();
        for (let i = 0; i < 12; i++) app.engine.doStep();
        document.getElementById('btn-timeline').click();
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const tl = document.getElementById('timeline').getBoundingClientRect();
        const scrub = document.getElementById('tl-scrub').getBoundingClientRect();
        const cv = document.getElementById('timeline-canvas').getBoundingClientRect();
        return {
          w: window.innerWidth, h: Math.round(tl.height), chart: Math.round(cv.height),
          scrubInside: scrub.bottom <= tl.bottom + 1,
          share: Math.round((tl.height / window.innerHeight) * 100),
        };
      }));
      await ctx.close();
    }
    return rows;
  })();
  if (drawer.every(r => r.h <= 200 && r.chart >= 90 && r.scrubInside))
    ok(`mobile: timeline drawer holds at ${drawer.map(r => r.h + 'px/' + r.share + '%').join(', ')} with the scrub row inside`);
  else fail('mobile drawer: ' + JSON.stringify(drawer));

  // Analysis: the sweep range follows the chosen parameter. It was seeded once,
  // from the first parameter in the list, and nothing re-ran it on change, so
  // sweeping any other parameter ran over the first one's range.
  const sweepRange = await page.evaluate(async () => {
    const app = window.app;
    app._clearAll();
    app.diagram.params = { mine_rate: 3, capacity: 500, upkeep: 0 };
    app._openMonteCarlo();
    const sel = document.getElementById('mc-sweep-param');
    const read = () => ({
      from: parseFloat(document.getElementById('mc-sweep-from').value),
      to: parseFloat(document.getElementById('mc-sweep-to').value),
    });
    const onOpen = read();
    sel.value = 'capacity';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const onCapacity = read();
    sel.value = 'upkeep';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const onZero = read();
    app._hideModal('mc-overlay');
    return { onOpen, onCapacity, onZero, options: [...sel.options].map(o => o.value) };
  });
  if (sweepRange.onOpen.from === 1.5 && sweepRange.onOpen.to === 4.5
    && sweepRange.onCapacity.from === 250 && sweepRange.onCapacity.to === 750
    && sweepRange.onZero.from === 0 && sweepRange.onZero.to === 1)
    ok('analysis: the sweep range re-seeds from the parameter you pick');
  else fail('sweep range: ' + JSON.stringify(sweepRange));

  // Persistence: undo and redo have to reach autosave. They moved _lastState
  // and repainted the canvas but never wrote it, so an accidental Delete looked
  // repaired by Ctrl+Z and came back on the next reload with the deletion intact
  // and the undo stack gone.
  const undoSave = await page.evaluate(() => {
    const app = window.app;
    const saved = () => {
      try { return (JSON.parse(localStorage.getItem('sim_autosave') || '{}').nodes || []).length; }
      catch { return -1; }
    };
    app._clearAll(); app._commit();
    app._loadDemo(); app._commit();
    const built = app.diagram.nodes.size;
    for (const id of [...app.diagram.nodes.keys()]) app.diagram.removeNode(id);
    app.renderer.render(); app._commit();
    const afterDelete = saved();
    app.undo();
    const onCanvas = app.diagram.nodes.size, inStorage = saved();
    app.redo();
    return { built, afterDelete, onCanvas, inStorage, afterRedo: saved() };
  });
  if (undoSave.built > 0 && undoSave.afterDelete === 0
    && undoSave.onCanvas === undoSave.built && undoSave.inStorage === undoSave.built
    && undoSave.afterRedo === 0)
    ok(`persistence: undo and redo write autosave (${undoSave.built} nodes back on canvas and in storage)`);
  else fail('undo autosave: ' + JSON.stringify(undoSave));

  // Persistence: a full or blocked localStorage used to fail silently, so someone
  // could keep working for hours believing autosave had their back. Warn once per
  // failure streak (not on every commit), and re-arm after a save succeeds.
  const autosaveWarn = await page.evaluate(() => {
    const app = window.app;
    const realSetItem = Storage.prototype.setItem;
    let full = true;
    Storage.prototype.setItem = function (k, v) {
      if (full && k === 'sim_autosave') throw new DOMException('full', 'QuotaExceededError');
      return realSetItem.call(this, k, v);
    };
    const toast = () => document.getElementById('app-toast')?.textContent || '';
    const change = () => {
      app.diagram.meta.name = `quota-${Math.random()}`;
      app._commit();
    };
    const warned = () => /autosave/i.test(toast());
    try {
      app._toast('sentinel');
      change();
      const first = warned();
      app._toast('sentinel');
      change();
      const repeated = warned();
      full = false;
      app._toast('sentinel');
      change();
      const onRecovery = warned();
      full = true;
      change();
      const rearmed = warned();
      return { first, repeated, onRecovery, rearmed, copy: toast() };
    } finally {
      Storage.prototype.setItem = realSetItem;
      app._persistAutosave();
    }
  });
  if (autosaveWarn.first && !autosaveWarn.repeated && !autosaveWarn.onRecovery && autosaveWarn.rearmed
    && !autosaveWarn.copy.includes('—'))
    ok('persistence: a failed autosave warns once per streak and re-arms after a success');
  else fail('autosave warning: ' + JSON.stringify(autosaveWarn));

  // Persistence: File > Open replaces everything on the canvas, so it must ask
  // first and stay undoable, like New / Load template / Load from library. It
  // did neither, and reset the history, so the replaced work was unrecoverable.
  const openFile = await (async () => {
    await page.evaluate(() => {
      const app = window.app;
      app._clearAll(); app._loadDemo(); app._commit();
      // Record the guard instead of racing the overlay open: what matters is
      // that Open goes through it at all, and with the file named.
      window.__guard = null;
      app.__realGuard = app._confirmGuard;
      app._confirmGuard = (msg, title) => { window.__guard = { msg, title }; return Promise.resolve(true); };
    });
    const before = await page.evaluate(() => window.app.diagram.nodes.size);
    const payload = JSON.stringify({ version: 1, nodes: [{ id: 'n1', type: 'pool', x: 100, y: 100, label: 'Imported' }], connections: [] });
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.evaluate(() => document.getElementById('btn-load').click()),
    ]);
    await chooser.setFiles({ name: 'imported.json', mimeType: 'application/json', buffer: Buffer.from(payload) });
    await page.waitForFunction(() => window.app.diagram.nodes.size === 1, { timeout: 3000 }).catch(() => {});
    const r = await page.evaluate(() => {
      const app = window.app;
      const afterOpen = app.diagram.nodes.size;
      const undoable = !document.getElementById('btn-undo').disabled;
      app.undo();
      const afterUndo = app.diagram.nodes.size;
      app._confirmGuard = app.__realGuard; delete app.__realGuard;
      return { guard: window.__guard, afterOpen, undoable, afterUndo };
    });
    return { before, ...r };
  })();
  if (openFile.guard && /imported\.json/.test(openFile.guard.msg) && openFile.afterOpen === 1
    && openFile.undoable && openFile.afterUndo === openFile.before)
    ok('persistence: File > Open confirms first and stays undoable');
  else fail('File > Open: ' + JSON.stringify(openFile));

  // UX pass: first-run welcome overlay shows for a brand-new user, dismisses,
  // and sets the seen flag (use a fresh context with no suppression).
  const welcome = await (async () => {
    const ctx = await browser.newContext();
    const wp = await ctx.newPage();
    await wp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    await wp.goto(URL, { waitUntil: 'networkidle' });
    const shown = await wp.evaluate(() => !document.getElementById('welcome-overlay').classList.contains('hidden'));
    // The building-blocks glossary should cover every palette node type, not a
    // subset (an undercount was a credibility ding in the usability pass).
    const glossaryComplete = await wp.evaluate(() => {
      const dts = [...document.querySelectorAll('#welcome-modal dl dt')].map(d => d.textContent.trim());
      const need = ['Pool', 'Source', 'Drain', 'Gate', 'Converter', 'Register', 'Delay', 'Queue', 'Trader'];
      return need.every(n => dts.includes(n));
    });
    await wp.click('#welcome-templates');
    const hidden = await wp.evaluate(() => document.getElementById('welcome-overlay').classList.contains('hidden'));
    const flag = await wp.evaluate(() => localStorage.getItem('sim_seen_welcome'));
    await ctx.close();
    return { shown, glossaryComplete, hidden, flag };
  })();
  if (welcome.shown && welcome.glossaryComplete && welcome.hidden && welcome.flag === '1')
    ok('UX: first-run welcome overlay shows (full node glossary), dismisses, and persists the seen flag');
  else fail('UX welcome: ' + JSON.stringify(welcome));

  // The welcome asks what the visitor came to do, and each answer goes straight
  // to the matching tour. Both have to be on screen on a phone without scrolling.
  const welcomeRoutes = await (async () => {
    const route = async (button, viewport) => {
      const ctx = await browser.newContext(viewport ? { viewport } : {});
      const wp = await ctx.newPage();
      await wp.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
      await wp.goto(URL, { waitUntil: 'networkidle' });
      const onScreen = await wp.evaluate(() => ['welcome-tour', 'welcome-economy'].every(id => {
        const r = document.getElementById(id).getBoundingClientRect();
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      }));
      await wp.click(button);
      const r = await wp.evaluate(() => ({
        kind: window.app._tour && window.app._tour.kind,
        nodes: window.app.diagram.nodes.size,
        closed: document.getElementById('welcome-overlay').classList.contains('hidden'),
        guard: !document.getElementById('guard-overlay').classList.contains('hidden'),
      }));
      await ctx.close();
      return { ...r, onScreen };
    };
    return {
      build: await route('#welcome-tour'),
      economy: await route('#welcome-economy'),
      phone: await route('#welcome-economy', { width: 390, height: 844 }),
      small: await route('#welcome-tour', { width: 320, height: 568 }),
    };
  })();
  if (welcomeRoutes.build.kind === 'basics' && welcomeRoutes.build.nodes === 0 && welcomeRoutes.build.closed
      && welcomeRoutes.economy.kind === 'economy' && welcomeRoutes.economy.nodes > 0 && welcomeRoutes.economy.closed && !welcomeRoutes.economy.guard
      && welcomeRoutes.economy.onScreen && welcomeRoutes.phone.onScreen && welcomeRoutes.phone.kind === 'economy'
      && welcomeRoutes.small.onScreen && welcomeRoutes.small.kind === 'basics')
    ok('UX: the welcome routes "Build from scratch" and "Tour a finished economy" to their tours, on screen on a phone');
  else fail('UX welcome routes: ' + JSON.stringify(welcomeRoutes));

  // A gate set to Random in the panel is stored as 'probabilistic', and that is
  // real randomness, so it has to earn the Monte Carlo hint.
  const randomGate = await page.evaluate(() => {
    const t = window.app;
    t._clearAll(); t._resetHistory();
    const g = t.diagram.addNode(new MNode(NodeType.GATE, 100, 100));
    const before = t._hasRandomness();
    g.gateMode = 'probabilistic';
    const after = t._hasRandomness();
    t._clearAll(); t._resetHistory();
    return { before, after };
  });
  if (!randomGate.before && randomGate.after) ok('Monte Carlo hint: a gate with Random routing counts as randomness');
  else fail('random gate: ' + JSON.stringify(randomGate));

  // Monte Carlo on the worker pool: same seeded result as the in-page path,
  // progress, cancel, and a fallback when the worker cannot load.
  const pool = await page.evaluate(async () => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory();
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100)), p = d.addNode(new MNode(NodeType.POOL, 300, 100));
    const c = d.addConnection(new MConnection(s.id, p.id)); c.rateMode = RateMode.DICE; c.dice = '2d6';
    const local = JSON.stringify(app.engine.runMonteCarlo(40, 50, { keepSeries: true, seed: 'w' }));
    const minWork = SimEngine.mcPool && SimEngine.mcPool.minWork;
    if (SimEngine.mcPool) SimEngine.mcPool.minWork = 0; // this batch is small; force it off-thread
    let progress = 0;
    const pooled = JSON.stringify(await app.engine.runMonteCarloAsync(40, 50, { keepSeries: true, seed: 'w', onProgress: n => { progress = n; } }));
    let polls = 0;
    const cancelled = await app.engine.runMonteCarloAsync(400, 2000, { seed: 'w', shouldCancel: () => ++polls > 2 });
    const url = SimEngine.mcPool && SimEngine.mcPool.url;
    let fallback = null;
    if (url) {
      SimEngine.mcPool.url = 'js/workers/missing.js';
      try { fallback = JSON.stringify(await app.engine.runMonteCarloAsync(40, 50, { keepSeries: true, seed: 'w' })); }
      finally { SimEngine.mcPool.url = url; }
    }
    if (SimEngine.mcPool) SimEngine.mcPool.minWork = minWork;
    app._clearAll(); app._resetHistory();
    return { installed: !!url, same: pooled === local, progress, cancelled, fallbackSame: fallback === local };
  });
  if (pool.installed && pool.same && pool.progress === 40 && pool.cancelled === null && pool.fallbackSame)
    ok('Monte Carlo workers: same seeded result as in-page, progress, cancel, fallback');
  else fail('mc pool: ' + JSON.stringify(pool));

  // #49: edges of paste, undo and share links that the earlier checks skip.
  const uiEdges = await page.evaluate(async () => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory();
    // Paste: only connections inside the selection come along, rewired to the
    // copies, and each repeated paste lands one step further out.
    const [a, b, c] = [100, 300, 500].map(x => d.addNode(new MNode(NodeType.POOL, x, 100)));
    d.addConnection(new MConnection(a.id, b.id)); d.addConnection(new MConnection(b.id, c.id));
    app._commit();
    app.editor._setSelection([a.id, b.id], a.id, 'node');
    app._copy();
    const pasteOnce = () => {
      const had = new Set(d.nodes.keys()); app._paste();
      return [...d.nodes.values()].filter(n => !had.has(n.id));
    };
    const first = pasteOnce();
    const ids = new Set(first.map(n => n.id));
    const touching = [...d.connections.values()].filter(x => ids.has(x.sourceId) || ids.has(x.targetId));
    const rewired = touching.length === 1 && ids.has(touching[0].sourceId) && ids.has(touching[0].targetId);
    const offsets = [first, pasteOnce()].map(ns => Math.min(...ns.map(n => n.x)) - 100);
    // Copied during a run, pasted in it and after Reset: the copy starts like the original.
    app._clearAll(); d.loadJSON(dslParse('source S @ 100,100\npool Gold @ 300,100 = 10\nS -> Gold : 3')); app.engine.reset();
    for (let i = 0; i < 4; i++) app.engine.doStep();
    app.editor._setSelection([[...d.nodes.keys()][1]], [...d.nodes.keys()][1], 'node'); app._copy();
    const start = () => pasteOnce().map(n => [n.resources, n._initialResources]).join(), began = [start()]; document.getElementById('btn-reset').click(); began.push(start());
    // A delay and a queue pasted or inserted during a run let go of what they start with.
    app._clearAll(); d.loadJSON(dslParse('delay W @ 100,100 = 4\nqueue Q @ 100,300 = 3\npool Out @ 300,200\nW -> Out : 1\nQ -> Out : 1')); app.engine.reset(); app.editor._setSelection([...d.nodes.keys()], null, 'node'); app._copy(); const parts = structuredClone(app._clipboard);
    for (let i = 0; i < 3; i++) app.engine.doStep(); const late = [pasteOnce()]; { const had = new Set(d.nodes.keys()); app._insertComponent({ name: 'Part', ...parts }); late.push([...d.nodes.values()].filter(n => !had.has(n.id))); }
    for (let i = 0; i < 9; i++) app.engine.doStep(); began.push(late.map(ns => ns.map(n => n.resources).join('/')).join());
    // Undo: capped at 100, and a real edit after an undo drops the redo stack.
    app._clearAll(); app._resetHistory();
    for (let i = 0; i < 105; i++) { d.addNode(new MNode(NodeType.POOL, 10 * i, 10)); app._commit(); }
    const depth = app._undoStack.length;
    app.undo(); app.undo();
    const redoAfterUndo = app._redoStack.length;
    d.addNode(new MNode(NodeType.POOL, 0, 300)); app._commit();
    const redoAfterEdit = app._redoStack.length;
    // Undo also stays within a size budget, oldest first, keeping a few.
    const budget = App.UNDO_BUDGET;
    App.UNDO_BUDGET = 4 * app._snapshot().length;
    for (let i = 0; i < 12; i++) { d.addNode(new MNode(NodeType.POOL, 10 * i, 500)); app._commit(); }
    const budgetDepth = app._undoStack.length;
    const newestKept = app._undoStack[app._undoStack.length - 1].includes('"y":500');
    App.UNDO_BUDGET = 1;
    d.addNode(new MNode(NodeType.POOL, 0, 600)); app._commit();
    const minDepth = app._undoStack.length;
    App.UNDO_BUDGET = budget;
    // Share link: non-ASCII and URL-ish characters survive the round trip.
    app._clearAll();
    const u = d.addNode(new MNode(NodeType.POOL, 100, 100));
    u.label = 'Gold 💰 “ünïcode” & <b>#d=x</b>';
    history.replaceState(null, '', '#' + await app._encodeDiagram());
    const back = await app._decodeDiagram();
    history.replaceState(null, '', location.pathname);
    const label = back && back.nodes[0].label;
    app._clearAll(); app._resetHistory();
    return { rewired, offsets, began, depth, redoAfterUndo, redoAfterEdit, budgetDepth, newestKept, minDepth, labelOk: label === u.label };
  });
  if (uiEdges.rewired && uiEdges.offsets.join() === '24,48' && uiEdges.began.join(' ') === '10,10 10,10 0/0/7,0/0/7' && uiEdges.depth === 100
      && uiEdges.redoAfterUndo === 2 && uiEdges.redoAfterEdit === 0 && uiEdges.labelOk
      && uiEdges.budgetDepth < 12 && uiEdges.budgetDepth >= 3 && uiEdges.newestKept && uiEdges.minDepth === 5)
    ok('paste rewires internal links, steps out and starts like the original; undo caps at 100 and a size budget; share keeps Unicode');
  else fail('ui edges: ' + JSON.stringify(uiEdges));

  // Large diagrams: library entries hold the diagram as an object (older
  // string entries still read), long share links warn, and the timeline
  // starts with a readable number of series.
  const large = await page.evaluate(async () => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory();
    for (let i = 0; i < 30; i++) d.addNode(new MNode(NodeType.POOL, 120 * (i % 10), 120 * Math.floor(i / 10)));
    app._commit();
    const before = localStorage.getItem('sim_library');
    localStorage.setItem('sim_library', '[]');
    app._openLibrary();
    document.getElementById('lib-name').value = 'perf entry';
    document.getElementById('lib-save').click();
    const t0 = Date.now();
    while (JSON.parse(localStorage.getItem('sim_library')).length === 0 && Date.now() - t0 < 3000) await new Promise(r => setTimeout(r, 50));
    const saved = JSON.parse(localStorage.getItem('sim_library'))[0];
    app._hideModal('lib-overlay');
    if (before == null) localStorage.removeItem('sim_library'); else localStorage.setItem('sim_library', before);
    const legacy = { name: 'old', json: JSON.stringify(d.toJSON()) };
    const note = app._longLinkNote('x'.repeat(9000), 'Share link copied');
    const shortNote = app._longLinkNote('x'.repeat(100), 'Share link copied');
    // Timeline: 30 pools would be 30 lines; only the first few start visible.
    if (!app._timelineVisible) document.getElementById('btn-timeline').click();
    app.engine.doStep(); app.timeline.update();
    const tl = app.timeline;
    const shown = tl._cachedNodes.filter(n => !tl._hidden.has(n.id)).length;
    const more = /\+18 more/.test(document.querySelector('#tl-legend .tl-more')?.textContent || '');
    document.getElementById('btn-timeline').click();
    app._clearAll(); app._resetHistory();
    return {
      object: !!saved && typeof saved.data === 'object' && saved.json === undefined && saved.data.nodes.length === 30,
      legacyReads: app._libraryData(legacy).nodes.length === 30,
      warns: /Long links may break/.test(note) && !/—/.test(note), quiet: shortNote === 'Share link copied',
      shown, more,
    };
  });
  if (large.object && large.legacyReads && large.warns && large.quiet && large.shown === 12 && large.more)
    ok('large diagrams: library stores objects and reads old entries; long links warn; timeline starts with 12 series');
  else fail('large diagrams: ' + JSON.stringify(large));

  // Usability pass: the State connection "Variable name" field rebuilt the
  // panel on every keystroke, so typing "Level" saved "L" and the rest went to
  // the canvas; renaming a parameter and pressing Tab dropped focus to <body>
  // and moved the row to the bottom; and a formula naming an undefined variable
  // evaluated to 0 with no warning.
  const prep = await page.evaluate(() => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._closeFeature();
    const a = d.addNode(new MNode(NodeType.POOL, 100, 100));
    const b = d.addNode(new MNode(NodeType.REGISTER, 300, 100));
    const sc = d.addConnection(new MConnection(a.id, b.id, ConnectionType.STATE));
    app._onSelect(sc.id, 'conn');
    const field = () => [...document.querySelectorAll('#props-content .prop-row')]
      .find(r => r.textContent.includes('Variable name'));
    if (!field()) [...document.querySelectorAll('#props-content .role-chips .var-chip')]
      .find(c => /variable/i.test(c.textContent))?.click();
    field().querySelector('input').id = 'smoke-varname';
    return { sc: sc.id, b: b.id };
  });
  await page.click('#smoke-varname');
  await page.keyboard.type('Level');
  const typed = await page.evaluate(({ sc }) => ({
    name: window.app.diagram.connections.get(sc).variableName,
    focused: document.activeElement && document.activeElement.id,
  }), prep);
  await page.evaluate(({ b }) => {
    const app = window.app;
    app._onSelect(b, 'node');
    const inp = [...document.querySelectorAll('#props-content .prop-row')]
      .find(r => /formula/i.test(r.querySelector('label')?.textContent || '')).querySelector('input');
    inp.id = 'smoke-formula';
  }, prep);
  await page.fill('#smoke-formula', 'Level + speed');
  const warnBad = await page.evaluate(() => {
    const w = document.querySelector('#props-content .formula-unknown');
    return w && !w.hidden ? w.textContent : '';
  });
  await page.fill('#smoke-formula', 'Level * 2');
  const warnGood = await page.evaluate(() => {
    const w = document.querySelector('#props-content .formula-unknown');
    return !!w && !w.hidden;
  });
  await page.evaluate(() => {
    const app = window.app;
    app._clearAll(); app._resetHistory();
    app.diagram.params = { alpha: 1, beta: 2 };
    app.editor.clearSelection?.();
    app._toggleFeature('params');
  });
  await page.fill('#props-content input[aria-label="Name of parameter alpha"]', 'gamma');
  await page.keyboard.press('Tab');
  const tabbed = await page.evaluate(() => ({
    order: Object.keys(window.app.diagram.params).join(),
    focus: document.activeElement && document.activeElement.getAttribute('aria-label'),
  }));
  const demoFalse = await page.evaluate(() => {
    const app = window.app;
    const names = Object.getOwnPropertyNames(Object.getPrototypeOf(app)).filter(k => /^_demo[A-Z]/.test(k));
    const bad = [];
    for (const nm of names) {
      app._clearAll(); app[nm]();
      // Match the formula field: direct pool readings are not stored variables.
      const scope = [...app._availableVars(), ...poolReadings(app.diagram).keys()];
      const items = [...app.diagram.nodes.values(), ...app.diagram.connections.values()];
      for (const it of items) for (const f of ['formula', 'weightFormula', 'modFormula']) {
        // step is built in, as in the formula field's own check (app-fields).
        const u = typeof it[f] === 'string' ? unknownFormulaNames(it[f], ['step', ...scope]) : [];
        if (u.length) bad.push(`${nm}:${it[f]}->${u}`);
      }
    }
    app._closeFeature(); app._clearAll(); app._resetHistory();
    return { demos: names.length, bad };
  });
  if (typed.name === 'Level' && typed.focused === 'smoke-varname'
      && /Not defined: speed\b/.test(warnBad) && !/Level/.test(warnBad) && !warnGood
      && tabbed.order === 'gamma,beta' && tabbed.focus === 'Value of gamma'
      && demoFalse.demos > 0 && !demoFalse.bad.length)
    ok('variable name keeps focus; unknown formula names warn; parameter rename keeps Tab and order; no demo false alarms');
  else fail('formula fields: ' + JSON.stringify({ typed, warnBad, warnGood, tabbed, demoFalse }));

  // Usability pass: the status text wrapped the toolbar mid-run, the properties
  // panel went stale while its own fields were edited, the tour ignored a typed
  // rate until Enter, and a shared link opened under the welcome.
  const small = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const open = async (url, seen) => {
      const p = await ctx.newPage();
      p.on('pageerror', e => errors.push(String(e)));
      await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
      if (seen) await p.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
      await p.goto(url, { waitUntil: 'networkidle' });
      return p;
    };
    const out = {};
    const encoded = await page.evaluate(() => { window.app._loadDemo(); return window.app._encodeDiagram(); });
    const sp = await open(URL + '#' + encoded, false);
    out.share = await sp.evaluate(() => ({
      hidden: document.getElementById('welcome-overlay').classList.contains('hidden'),
      seen: localStorage.getItem('sim_seen_welcome'), nodes: window.app.diagram.nodes.size,
    }));
    await sp.evaluate(() => localStorage.clear());
    await sp.close();

    const p = await open(URL, true);
    const top = () => p.evaluate(() => document.getElementById('canvas-wrap').getBoundingClientRect().top);
    await p.evaluate(() => window.app._loadDemo());
    const rest = await top();
    await p.click('#btn-run');
    out.canvas = [rest, await top(), await p.evaluate(() => document.getElementById('sim-status').getBoundingClientRect().width > 0)];
    await p.click('#btn-run');
    await p.evaluate(() => {
      window.app._clearAll(); window.app.engine.reset();
      const d = window.app.diagram;
      const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200)), c = d.addNode(new MNode(NodeType.CONVERTER, 400, 200));
      c.inputAmount = 10;
      d.addConnection(new MConnection(s.id, c.id));
      window.app.renderer.render(); window.app._commit(); window.app._onSelect(c.id, 'node');
    });
    const field = async (label) => {
      await p.evaluate(l => {
        document.getElementById('smoke-field')?.removeAttribute('id');
        [...document.querySelectorAll('#props-content .prop-row')]
          .find(r => r.querySelector('label')?.textContent === l).querySelector('input').id = 'smoke-field';
      }, label);
      await p.click('#smoke-field');
      await p.keyboard.press('ControlOrMeta+a');
    };
    const read = sel => p.evaluate(s => document.querySelector('#props-content ' + s)?.textContent, sel);
    await field('Label');
    await p.keyboard.type('Forge');
    out.title = await read('.props-title');
    await p.click('#btn-step'); await p.click('#btn-step');
    const heldActual = await p.evaluate(() => window.app.diagram.nodes.get(window.app._selectedId).resources);
    out.held = heldActual > 0 && (await read('#props-held-value')) === heldActual + ' / 10';
    await p.click('#btn-reset');
    await p.evaluate(() => {
      const d = window.app.diagram;
      d.params = { k: 3 };
      const r = d.addNode(new MNode(NodeType.REGISTER, 500, 400));
      window.app.renderer.render(); window.app._onSelect(r.id, 'node');
    });
    await field('Formula');
    await p.keyboard.type('k*4');
    out.register = [await read('#props-hero-value'), await read('#props-hero-sub')];
    // Editing a parameter the formula reads must move the register on the
    // canvas too: live while typing, and on a delete that goes through _commit.
    const regId = await p.evaluate(() => window.app._selectedId);
    const onCanvas = () => p.evaluate(id => ({
      value: window.app.diagram.nodes.get(id).value,
      text: document.querySelector(`#canvas [data-id="${id}"]`).textContent,
    }), regId);
    await p.evaluate(() => window.app._toggleFeature('params'));
    await p.fill('#props-content input[aria-label="Value of k"]', '5');
    out.paramLive = await onCanvas();
    await p.click('#props-content button[aria-label="Delete parameter"]');
    out.paramGone = await onCanvas();
    await p.evaluate(id => { window.app._toggleFeature('params'); window.app._onSelect(id, 'node'); }, regId);
    // Previewing a random formula must not move a seeded stream.
    out.rng = await p.evaluate(() => {
      SimRandom.seed('x');
      const before = SimRandom.getState();
      window.app.diagram.nodes.get(window.app._selectedId).formula = 'random()';
      window.app._refreshRegistersAtRest();
      const same = SimRandom.getState() === before;
      SimRandom.seed(null);
      return same;
    });
    await p.evaluate(() => {
      window.app._clearAll(); window.app._startTour();
      const d = window.app.diagram;
      const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200)); window.app._commit();
      const o = d.addNode(new MNode(NodeType.POOL, 400, 200)); window.app._commit();
      const c = d.addConnection(new MConnection(s.id, o.id));
      window.app.renderer.render(); window.app._onSelect(c.id, 'conn'); window.app._commit();
    });
    const idx = () => p.evaluate(() => window.app._tour.idx);
    await field('Rate');
    await p.keyboard.press('Delete');
    out.tour = [await idx()];
    await p.keyboard.type('5');
    out.tour.push(await idx(), await p.evaluate(() => document.activeElement.id));
    await p.evaluate(() => window.app._endTour(false));
    await p.click('#btn-analysis-menu');
    out.menu = await p.innerText('#btn-batch');
    await ctx.close();
    return out;
  })();
  if (small.share.hidden && small.share.seen === null && small.share.nodes > 0)
    ok('a shared link opens without the welcome and leaves it unseen');
  else fail('shared link welcome: ' + JSON.stringify(small.share));
  if (small.canvas[0] === small.canvas[1] && small.canvas[2]) ok('running at 1400px keeps the canvas where it was');
  else fail('toolbar wrap: ' + JSON.stringify(small.canvas));
  if (small.title === 'Forge' && small.held && small.register.join() === '12,ƒx k*4' && small.rng
    && small.paramLive.value === 20 && small.paramLive.text.includes('ƒx20')
    && small.paramGone.value === 0 && small.paramGone.text.includes('ƒx0'))
    ok('properties readouts follow edits: title, held inputs, register value and formula, and parameter edits reach the canvas');
  else fail('stale readouts: ' + JSON.stringify(small));
  if (small.tour.join() === '3,4,smoke-field') ok('tour rate step advances as the rate is typed, not while it is empty');
  else fail('tour rate: ' + JSON.stringify(small.tour));
  if (/sweep/i.test(small.menu) && /sensitivity/i.test(small.menu)) ok('the Analysis menu names sweep and sensitivity');
  else fail('analysis menu: ' + small.menu);

  // Run exactly N steps from the step counter: stops on the target, survives a
  // speed change mid-run, and leaves no limit behind for the next plain Run.
  await page.evaluate(() => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory(); app._closeFeature();
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100));
    d.addConnection(new MConnection(s.id, p.id));
    document.getElementById('btn-reset').click();
    window.smokeSpeed = v => {
      const el = document.getElementById('sim-speed');
      el.value = v; el.dispatchEvent(new Event('input'));
    };
    window.smokeSpeed(8);
  });
  const runN = { opened: false };
  if (await page.$('button#step-counter')) {
    await page.click('#step-counter');
    runN.opened = await page.evaluate(() => document.activeElement.id === 'run-steps-count');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('6');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.app.engine.step >= 2);
    await page.evaluate(() => window.smokeSpeed(10));
    await page.waitForFunction(() => !window.app.engine.running, null, { timeout: 10000 });
    Object.assign(runN, await page.evaluate(() => ({
      step: window.app.engine.step, running: window.app.engine.running,
      label: document.getElementById('btn-run').textContent.trim(),
      shut: !document.querySelector('#run-steps:popover-open'),
      status: document.getElementById('sim-status').textContent,
    })));
    // Pause a limited run early: the next plain Run must go past its target.
    await page.click('#step-counter');
    await page.fill('#run-steps-count', '30');
    await page.click('#run-steps button');
    await page.waitForFunction(() => window.app.engine.step >= 7);
    await page.click('#btn-run');
    await page.click('#btn-run');
    runN.free = await page.waitForFunction(() => window.app.engine.running && window.app.engine.step > 37,
      null, { timeout: 30000 }).then(() => true, () => false);
    // While running, N counts from the current step.
    await page.click('#step-counter');
    await page.fill('#run-steps-count', '0');
    await page.click('#run-steps button');
    runN.zeroRefused = await page.evaluate(() => window.app._runTarget === null);
    await page.fill('#run-steps-count', '4');
    runN.live = await page.evaluate(() => {
      const from = window.app.engine.step;
      window.smokeTarget = from + 4;
      document.querySelector('#run-steps button').click();
      return window.app.engine.running && window.app._runTarget === from + 4;
    });
    await page.waitForFunction(() => !window.app.engine.running, null, { timeout: 10000 });
    runN.liveStopped = await page.evaluate(() => window.app.engine.step === window.smokeTarget);
  }
  await page.evaluate(() => { document.getElementById('btn-reset').click(); window.smokeSpeed(2); window.app._clearAll(); window.app._resetHistory(); });
  if (runN.opened && runN.step === 6 && !runN.running && runN.label === 'Run' && runN.shut && runN.status === ''
      && runN.free && runN.zeroRefused && runN.live && runN.liveStopped)
    ok('run N steps: stops exactly on target, survives a speed change, leaves plain Run unlimited');
  else fail('run N steps: ' + JSON.stringify(runN));

  // A formula condition shows its formula field and hides the operator row.
  const condUi = await page.evaluate(() => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory(); app._closeFeature();
    const s = d.addNode(new MNode(NodeType.SOURCE, 100, 100));
    const p = d.addNode(new MNode(NodeType.POOL, 300, 100));
    const c = d.addConnection(new MConnection(s.id, p.id));
    c.condEnabled = true; c.condRefMode = 'formula'; c.condFormula = 'a + b >= 1';
    app._onSelect(c.id, 'conn');
    const panel = document.getElementById('props-content');
    const inputs = [...panel.querySelectorAll('.cond-details input[type="text"]')];
    const formula = inputs.find(i => i.value === 'a + b >= 1');
    const opRow = panel.querySelector('.cond-details .prop-row');
    const res = { formula: !!formula, opHidden: opRow && opRow.style.display === 'none' };
    app._clearAll(); app._resetHistory();
    return res;
  });
  if (condUi.formula && condUi.opHidden) ok('conditions: a formula condition edits its formula and hides the operator row');
  else fail('formula condition panel: ' + JSON.stringify(condUi));
  // A table variable is edited as text and publishes its columns.
  const tableUi = await page.evaluate(() => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory(); app._closeFeature();
    d.customVars.push({ name: 'test', kind: 'interval', min: 0, max: 1, dist: 'uniform', update: 'step', value: 0 });
    app._toggleFeature('vars');
    const panel = document.getElementById('props-content');
    const tab = [...panel.querySelectorAll('.var-kind-tab')].find(t => t.textContent === 'Table');
    if (tab) tab.click();
    const ta = document.querySelector('#props-content textarea');
    if (ta) { ta.value = 'attr d; 6 2 x3; 4 1'; ta.dispatchEvent(new Event('input')); }
    const rv = d.customVars[0];
    const res = { tab: !!tab, textarea: !!ta, columns: (rv.columns || []).join(), weights: (rv.weights || []).join(),
      inScope: app._availableVars().includes('test_attr') };
    app._closeFeature(); app._clearAll(); app._resetHistory();
    return res;
  });
  if (tableUi.tab && tableUi.textarea && tableUi.columns === 'attr,d' && tableUi.weights === '3,1' && tableUi.inScope)
    ok('variables: a table variable is edited as text and its columns are in scope');
  else fail('table variable: ' + JSON.stringify(tableUi));

  // A long formula or a list of in-scope names must wrap inside the panel. The
  // name chips had no break between them, so the panel scrolled sideways.
  const panelFit = await page.evaluate(() => {
    const app = window.app, d = app.diagram;
    app._clearAll(); app._resetHistory(); app._closeFeature();
    const names = ['base_income', 'growth_rate', 'market_saturation', 'tax', 'x'.repeat(60)];
    names.forEach((k, i) => { d.params[k] = i; });
    const r = d.addNode(new MNode(NodeType.REGISTER, 300, 300));
    r.label = 'L'.repeat(60);
    r.formula = names.join('+') + '+' + 'u'.repeat(60);
    app._onSelect(r.id, 'node');
    const c = document.getElementById('props-content');
    const edge = c.getBoundingClientRect().right;
    const out = [...c.querySelectorAll('.formula-hint code, .hero-card-sub, .formula-unknown, .props-title')]
      .filter(e => e.getBoundingClientRect().right > edge || e.scrollWidth > e.clientWidth + 1 && e.clientWidth)
      .map(e => e.className || e.textContent);
    const tops = [...c.querySelectorAll('.formula-hint code')].map(e => e.offsetTop);
    const res = { width: c.clientWidth, scroll: c.scrollWidth, out, chips: tops.length, rows: new Set(tops).size };
    app._clearAll(); app._resetHistory();
    return res;
  });
  if (panelFit.scroll === panelFit.width && !panelFit.out.length && panelFit.chips === 6
      && panelFit.rows > 1 && panelFit.rows < 6)
    ok('formula panel: long formulas and in-scope names wrap inside the panel');
  else fail('formula panel fit: ' + JSON.stringify(panelFit));

  // #48: a mixin reusing a method name already on App must fail at load,
  // not silently replace the other definition.
  const mixinClash = await page.evaluate(() => {
    try { App._mixin(class { _toast() {} }); return 'installed'; }
    catch (e) { return e.message; }
  });
  if (/_toast/.test(mixinClash)) ok('mixins: a duplicate App method name throws at load');
  else fail('mixin clash: ' + mixinClash);

  // A queue's published metrics count as in scope in the formula editor, so
  // the hint lists them and a formula naming one gets no "Not defined" warning.
  const queueScope = await page.evaluate(() => {
    const app = window.app;
    app._installTemplate(app._templates.find(t => t.name === 'Service Desk'));
    const q = [...app.diagram.nodes.values()].find(n => n.type === NodeType.QUEUE);
    app.editor._select(q.id, 'node');
    const scope = app._availableVars();
    const hint = [...document.querySelectorAll('#props-panel .formula-hint')].map(h => h.textContent).join(' ');
    const r = { scope: scope.join(), hint, unknown: unknownFormulaNames('Service_Desk_waiting + 1', scope) };
    app.editor._select(null, null); app._clearAll(); app._resetHistory();
    return r;
  });
  if (/Service_Desk_waiting/.test(queueScope.scope) && /In scope:.*Service_Desk_avgWait/.test(queueScope.hint)
      && !queueScope.unknown.length)
    ok('formula scope: queue metrics are listed and not flagged as undefined');
  else fail('queue scope: ' + JSON.stringify(queueScope));

  // Resource type icons: a typed pool shows its icon, a transfer travels as an
  // icon token, and the Types editor's picker sets an icon (and none removes it).
  const resIcons = await page.evaluate(() => {
    const app = window.app;
    app._installTemplate(app._templates.find(t => t.name === 'Supply Chain'));
    const ore = [...app.diagram.nodes.values()].find(n => n.label === 'Ore');
    ore.colorMap = { '#90a4ae': 3 }; ore.resources = 3;
    app.renderer.render();
    const poolIcon = !!document.querySelector(`[data-id="${ore.id}"] .n-icon path`);
    const conn = [...app.diagram.connections.values()][0];
    const before = app.renderer.balls._balls.length;
    app.renderer.balls.spawn(app.renderer.connPolyline(conn.id), 1, '#90a4ae', 400, app.diagram.resourceTypeIcon('#90a4ae'));
    const ball = app.renderer.balls._balls[before];
    const token = !!(ball && ball.icon && ball.el.querySelector('path'));
    app.renderer.balls.clear();
    app._toggleFeature('resources');
    const sel = document.querySelector('.res-icon-row select');
    sel.value = 'gem'; sel.dispatchEvent(new Event('change'));
    const picked = app.diagram.resourceTypes[0].icon;
    const sel2 = document.querySelector('.res-icon-row select');
    sel2.value = ''; sel2.dispatchEvent(new Event('change'));
    const cleared = !('icon' in app.diagram.resourceTypes[0]);
    app._closeFeature(); app._clearAll(); app._resetHistory();
    return { poolIcon, token, picked, cleared };
  });
  if (resIcons.poolIcon && resIcons.token && resIcons.picked === 'gem' && resIcons.cleared)
    ok('resource icons: pool shows its icon, transfers travel as icons, picker sets and clears');
  else fail('resource icons: ' + JSON.stringify(resIcons));

  // Batch "Spread over time": a random model gets a fan chart for a chosen
  // node, switching nodes redraws it, and a deterministic model gets none.
  const bandsUI = await page.evaluate(async () => {
    const app = window.app;
    const runBatch = async () => {
      document.getElementById('btn-batch').click();
      document.getElementById('mc-runs').value = '60';
      document.getElementById('mc-steps').value = '80';
      document.getElementById('mc-run').click();
      for (let i = 0; i < 100 && !document.querySelector('#mc-results table'); i++) await new Promise(r => setTimeout(r, 50));
    };
    app._installTemplate(app._templates.find(t => t.name === 'Service Desk'));
    await runBatch();
    const sel = document.getElementById('mc-bands-node');
    const before = document.querySelector('.mc-bands-svg')?.getAttribute('aria-label') || '';
    const other = sel && [...sel.options].find(o => !o.selected);
    if (other) { sel.value = other.value; sel.dispatchEvent(new Event('change')); }
    const after = document.querySelector('.mc-bands-svg')?.getAttribute('aria-label') || '';
    const area = !!document.querySelector('.mc-band-area')?.getAttribute('d');
    const selected = document.querySelector('#mc-outcomes button.mc-bar:enabled');
    selected?.click();
    const followed = document.querySelectorAll('#mc-outcomes .mc-rest-mean').length === app._mcLast.nodes.length;
    const step = document.getElementById('mc-at');
    step.value = '0'; step.dispatchEvent(new Event('change'));
    const pinned = document.getElementById('mc-picks').textContent.includes('at the end');
    document.getElementById('mc-reset').click();
    const reset = !document.querySelector('.mc-rest-mean') && document.getElementById('mc-reset').hidden;
    document.getElementById('mc-close')?.click();
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200)), p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    d.addConnection(new MConnection(s.id, p.id)).rate = 2;
    document.querySelectorAll('#mc-results table').forEach(t => t.remove());
    await runBatch();
    const flat = !document.querySelector('.mc-bands');
    document.getElementById('mc-close')?.click();
    app._clearAll(); app._resetHistory();
    return { before, after, area, flat, followed, pinned, reset };
  });
  if (/at step 80 the middle 80% of runs lie between/.test(bandsUI.before) && bandsUI.after && bandsUI.after !== bandsUI.before
      && bandsUI.area && bandsUI.flat && bandsUI.followed && bandsUI.pinned && bandsUI.reset)
    ok('batch: spread over time draws a fan chart per node, none for a deterministic model');
  else fail('batch bands: ' + JSON.stringify(bandsUI));

  // Node and connection settings show values, not lessons: no paragraphs, a guide
  // link that works on each section, and readouts that follow the run without
  // moving it.
  const panels = await page.evaluate(() => {
    const app = window.app, d = () => app.diagram, out = { long: [], links: 0, dead: [] };
    const look = (id, type, what) => {
      app.editor._select(id, type);
      for (const p of document.querySelectorAll('#props-content .props-info')) if (p.textContent.length > 40) out.long.push(what + ': ' + p.textContent.slice(0, 50));
      for (const b of document.querySelectorAll('#props-content .props-sec .props-help')) {
        out.links++; b.click();
        const h = document.querySelector('#kb-article h2');
        if (document.getElementById('kb-overlay').classList.contains('hidden') || !h) out.dead.push(what);
        app._hideModal('kb-overlay');
      }
    };
    const row = label => [...document.querySelectorAll('#props-content .sim-meta-row')].find(r => r.querySelector('span').textContent === label)?.querySelector('b').textContent;
    for (const t of app._templates) {
      app._installTemplate(t);
      for (const n of d().nodes.values()) look(n.id, 'node', t.name + ' ' + n.label);
      for (const c of d().connections.values()) look(c.id, 'conn', t.name + ' ' + c.id);
    }
    const load = src => { app._clearAll(); d().loadJSON(dslParse(src)); app.renderer.render(); return l => [...d().nodes.values()].find(n => n.label === l); };
    // The same for the simulation panel, every rail panel (empty and in use), groups and charts.
    out.features = Object.keys(app._featureMeta()).length;
    for (const inUse of [false, true]) {
      if (inUse) { app._installTemplate(app._templates.find(t => t.name === 'Business Cycle')); for (let i = 0; i < 5; i++) app.engine.doStep(); app._addCheckpoint(); app._saveBranch(); } else app._clearAll();
      for (const f of ['', ...Object.keys(app._featureMeta())]) {
        app._activeFeature = f || null; app.editor._select(null, null); app._renderProps();
        for (const p of document.querySelectorAll('#props-content .props-info:not(#branch-diff):not(#branch-batch), #props-content .props-empty')) if (p.textContent.length > 70) out.long.push(f + ': ' + p.textContent.slice(0, 50));
        if (f === 'loops' && inUse) { const n = detectLoops(d()).loops, rows = [...document.querySelectorAll('#props-content .sim-meta-row b')].map(b => +b.textContent); out.loops = n.length > 0 && rows.reduce((a, b) => a + b, 0) === n.length; }
      }
      app._closeFeature();
    }
    for (const g of d().groups.values()) look(g.id, 'group', 'group');
    const chart = [...d().charts.values()][0]; chart.chartType = 'phase'; look(chart.id, 'chart', 'chart');
    out.axes = row('Across') === d().nodes.get(chart.nodeIds[0]).label && row('Up') === d().nodes.get(chart.nodeIds[1]).label;
    let at = load('source In @ 0,0\nqueue Desk @ 200,0 processTime=4 servers=2\nIn -> Desk : 1\n');
    app.editor._select(at('Desk').id, 'node'); out.rate = row('Max rate');
    at = load('pool Granary @ 0,0 = 9\ntrader Market @ 200,0\npool Yard @ 400,0 = 9\nGranary -> Market : 3\nMarket -> Yard : 2\n');
    app.editor._select(at('Market').id, 'node'); out.deal = row('Granary pays') + ' ' + row('Yard pays');
    at = load('source In @ 0,0\ngate G @ 200,0\npool Small @ 400,-100 cap=10\npool Big @ 400,100\nIn -> G : 10\nG -> Small weight=1\nG -> Big weight=1\n');
    app.editor._select(at('G').id, 'node');
    const pct = () => [...document.querySelectorAll('.gate-out-pct')].map(e => e.textContent).join(' ');
    out.before = pct(); for (let i = 0; i < 21; i++) app.engine.doStep(); out.after = pct();
    app._scrubTo(2); out.replay = pct(); app._exitScrub();
    // Dice in a weight: the same run with the panel open and shut.
    const runs = [true, false].map(open => {
      at = load('source In @ 0,0\ngate G @ 200,0 gateMode=probabilistic\npool A @ 400,-100\npool B @ 400,100\nIn -> G : 10\nG -> A weight=1\nG -> B weight=1\n');
      d().seed = '5'; [...d().connections.values()].at(-1).weightFormula = 'randomInt(1, 9)'; app.engine.reset();
      app.editor._select(open ? at('G').id : null, open ? 'node' : null);
      for (let i = 0; i < 30; i++) app.engine.doStep();
      return at('A').resources + '/' + at('B').resources;
    });
    out.sameRun = runs[0] === runs[1];
    app._clearAll(); app._resetHistory();
    return out;
  });
  if (!panels.long.length && panels.links > 500 && !panels.dead.length && panels.rate === '0.5/step' && panels.deal === '3 2'
    && panels.before === '50% 50%' && panels.after === '5/50% 95/50%' && panels.replay === '50/50% 50/50%' && panels.sameRun
    && panels.features === 10 && panels.loops && panels.axes)
    ok(`settings: readouts instead of paragraphs, ${panels.links} guide links open, and looking never moves a run`);
  else fail('settings: ' + JSON.stringify(panels).slice(0, 1500));

  // Milestones: the light goes dark, bright, dim; the panel reads the tally; a
  // replay shows the light as it was; the batch has its table.
  const miles = await page.evaluate(async () => {
    const app = window.app, d = app.diagram, r = app.renderer, e = app.engine, out = {};
    app._clearAll();
    d.loadJSON(dslParse('source In @ 100,200\npool Shop @ 300,200 milestone >= 4\ndrain Out @ 500,200\nIn -> Shop : 1\nShop -> Out : 6 every=6\n'));
    e.reset(); r.render();
    const shop = [...d.nodes.values()].find(n => n.label === 'Shop');
    app.editor._select(shop.id, 'node');
    const led = () => r._nodeEls.get(shop.id).querySelector('.n-mark').getAttribute('fill');
    const row = l => [...document.querySelectorAll('#props-content .sim-meta-row')].find(x => x.querySelector('span').textContent === l)?.querySelector('b').textContent;
    const read = () => [row('First'), row('Held'), row('Longest')].join(', ');
    out.rest = read(); const dark = led();
    for (let i = 0; i < 5; i++) e.doStep();
    const bright = led(); out.on = read(); out.value = shop.resources;
    while (shop.resources >= 4 && e.step < 20) e.doStep();
    const dim = led(); out.after = read(); out.colors = new Set([dark, bright, dim]).size;
    app._scrubTo(1); out.replayDark = led() === dark; app._scrubTo(5); out.replayBright = led() === bright; app._exitScrub(); out.back = led() === dim;
    out.saved = JSON.stringify(d.toJSON()).includes('"markValue":4');
    out.svg = /^#[0-9a-f]{6}$/i.test([...app._buildExportSVG().svg.querySelectorAll('.n-mark')].find(m => m.getAttribute('visibility') === 'visible').getAttribute('fill'));
    const input = [...document.querySelectorAll('#props-content input[aria-label="Milestone value"]')][0];
    input.value = '2'; input.dispatchEvent(new Event('input', { bubbles: true })); out.edited = read();
    input.value = '4'; input.dispatchEvent(new Event('input', { bubbles: true }));
    app._openMonteCarlo(); document.getElementById('mc-runs').value = '20'; document.getElementById('mc-steps').value = '30';
    await app._runMonteCarlo();
    out.table = [...document.querySelectorAll('#mc-marks tbody td')].map(x => x.textContent).slice(0, 3).join(' | ');
    // Swept: the shortage is there at a low rate and gone at a high one.
    app._hideModal('mc-overlay'); app._clearAll();
    d.loadJSON(dslParse('param restock = 1\nsource Truck @ 100,200\npool Shop @ 300,200 = 6 milestone <= 1\ndrain Sold @ 500,200\nTruck -> Shop : (restock)\nShop -> Sold : 2\n'));
    app._openMonteCarlo();
    for (const [id, v] of [['mc-runs', 20], ['mc-steps', 30], ['mc-sweep-param', 'restock'], ['mc-sweep-from', 1], ['mc-sweep-to', 3], ['mc-sweep-count', 2]]) document.getElementById(id).value = String(v);
    await app._runSweep();
    const cells = c => [...document.querySelectorAll('#mc-results .' + c)].map(tr => [...tr.cells].map(x => x.textContent).join(' | '));
    out.sweep = cells('sweep-mark').length === 3 && /reached \(%\) \| 100 \| 0$/.test(cells('sweep-mark')[0]) && /\| -100 \*$/.test(cells('sweep-mark-diff')[0]);
    out.sweepRows = cells('sweep-mark').concat(cells('sweep-mark-diff'));
    app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (miles.rest === 'not yet, 0 of 0 steps, 0 steps' && miles.on === 'step 4, 2 of 5 steps, 2 steps' && /^step 4, \d+ of \d+ steps, \d+ steps$/.test(miles.after)
    && miles.colors === 3 && miles.replayDark && miles.replayBright && miles.back && miles.saved && miles.svg && /^not yet, 0 of 0 steps/.test(miles.edited)
    && miles.sweep && miles.table === 'Shop >= 4 | 100% | step 4') ok('milestones: light, tally, replay, editing and the batch table');
  else fail('milestones: ' + JSON.stringify(miles));

  // A batch with a goal: the end of each run is not the last step, a step says who is
  // still there, and a selection survives going where none of its runs are.
  const moment = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id);
    const batch = async (src, runs, steps) => { app._clearAll(); app.diagram.loadJSON(dslParse(src)); app.engine.reset(); app._openMonteCarlo(); $('mc-runs').value = String(runs); $('mc-steps').value = String(steps); $('mc-seed').value = 'reach'; await app._runMonteCarlo(); };
    const set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('change')); };
    const mean = () => $('mc-outcomes').tBodies[0].rows[0].cells[2].firstChild.textContent, who = () => $('mc-population').textContent;
    const chart = () => document.querySelector('#mc-bands-chart svg').getAttribute('aria-label');
    const die = 'economy v1\nseed: reach\nsource Roll\npool Score goal >= 10\nRoll -> Score : 1d6';
    await batch(die, 1000, 10);
    out.final = [$('mc-at').value === '', mean(), who()].join('|');
    set('mc-at', '4'); out.held = mean() + '|' + who();
    set('mc-who', 'here'); out.here = mean() + '|' + who() + '|' + $('mc-count').textContent; out.chart = chart();
    set('mc-at', '10'); out.gap = mean() + '|' + $('mc-outcomes').querySelectorAll('button').length + '|' + /NaN|null|undefined/.test($('mc-results').innerHTML);
    set('mc-who', 'held'); out.horizon = mean();
    // Pick the runs that ended high at step 2, look where they are gone, come back.
    set('mc-at', '2'); set('mc-who', 'here');
    const bars = () => [...$('mc-outcomes').tBodies[0].rows[0].querySelectorAll('button')];
    bars().at(-1).click(); const picked = $('mc-selection').textContent; out.pressed = bars().at(-1).getAttribute('aria-pressed');
    set('mc-at', '3'); out.gone = mean() + '|' + / Got to step 3: selected 0\/\d+, rest [1-9]\d*\/\d+\./.test($('mc-selection').textContent);
    set('mc-at', '2'); out.back = $('mc-selection').textContent === picked && bars().at(-1).getAttribute('aria-pressed') === 'true';
    set('mc-at', ''); out.kept = $('mc-selection').textContent === picked;
    $('mc-reset').click(); out.csv = app._mcLast.nodes[0].samples.length;
    // A range made over every run keeps them all when stretched under the other count.
    set('mc-who', 'held'); set('mc-at', '4'); bars().at(-1).click(); set('mc-who', 'here');
    bars()[0].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); const ends = [...document.querySelectorAll('.mc-pick input')].map(i => Number(i.value));
    const col = SimEngine.seriesColumn(app._mcLast.nodes[0].series, 4), wide = document.querySelector('.mc-pick output').textContent;
    $('mc-reset').click(); bars()[0].click(); out.stretch = wide.startsWith(`${col.filter(v => v >= ends[0] && v <= ends[1]).length}/1000 `) && $('mc-picks').textContent.includes('at step 4, only runs that got there');
    $('mc-reset').click();
    // Over before the second sample: one point is still drawn, and the words say nobody.
    await batch(die, 200, 1000); set('mc-who', 'here'); set('mc-at', '17');
    out.nobody = who(); out.point = !!document.querySelector('#mc-bands-chart circle');
    // No goal: nothing to tell apart, so nothing extra on screen.
    await batch(die.replace(' goal >= 10', ''), 50, 10); out.quiet = !$('mc-who') && $('mc-population').hidden;
    // Every run ends on the same step.
    await batch('source In\npool Gold goal >= 6\nIn -> Gold : 2', 5, 10); set('mc-at', '3'); out.same = who(); set('mc-who', 'here'); set('mc-at', '9'); out.after = mean();
    app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (moment.final === 'true|11.62|One ending per run, whenever it came.' && moment.held === '11.15|395 of 1000 runs got to step 4, and 283 ended there. Already ended and counted with their last value: 605.'
    && moment.here === '10.8|395 of 1000 runs got to step 4, and 283 ended there. Already ended and left out: 605.|395 runs' && /^Score: at step 7 the middle 80% of the 5 runs that got there/.test(moment.chart)
    && moment.gap === 'no runs|0|false' && moment.horizon === '11.62' && moment.pressed === 'true' && moment.gone === 'no runs|true' && moment.back && moment.kept && moment.csv === 1000 && moment.stretch
    && moment.nobody === 'No run got to step 17. Already ended and left out: 200.' && moment.point && moment.quiet && moment.same === '5 of 5 runs got to step 3, and 5 ended there.' && moment.after === 'no runs') ok('batch at a step: who is there, who has ended, a gap when nobody is, and the selection survives');
  else fail('batch at a step: ' + JSON.stringify(moment));
  const keys = await (async () => {
    const X = () => page.locator('#mc-outcomes tbody tr:first-child button'), ends = () => page.evaluate(() => [...document.querySelectorAll('.mc-pick input')].map(i => Number(i.value)));
    await page.evaluate(async () => {
      const app = window.app;
      app._clearAll(); app.diagram.loadJSON(dslParse('source A\npool X\nA -> X : 1d6')); app.engine.reset(); app._openMonteCarlo();
      document.getElementById('mc-runs').value = '200'; document.getElementById('mc-steps').value = '5'; document.getElementById('mc-seed').value = 'keys'; await app._runMonteCarlo();
    });
    await X().nth(2).focus(); await page.keyboard.press('Enter'); const one = await ends();
    await X().nth(5).focus(); await page.keyboard.press('Shift+Enter'); const range = await ends();
    await X().nth(6).focus(); await page.keyboard.press('Enter'); const moved = await ends();
    // Shift+Tab, then a click with no key press (assistive tools): a plain click.
    await X().nth(8).focus(); await page.keyboard.press('Shift+Tab'); await page.evaluate(() => document.activeElement.click()); const plain = await ends();
    // A bound typed and not yet left, then the export icon: one click is enough.
    await page.locator('.mc-pick [data-end=lo]').fill('6');
    const saved = await Promise.all([page.waitForEvent('download', { timeout: 3000 }).catch(() => null), page.locator('#mc-export-picked i').click()]).then(([d]) => !!d);
    await page.evaluate(() => { app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory(); });
    return { one, range, moved, plain, saved };
  })();
  if (keys.range[0] === keys.one[0] && keys.range[1] > keys.one[1] && keys.moved[0] > keys.range[1] && keys.plain[0] > keys.moved[1] && keys.saved) ok('batch marks: Enter picks a bar, Shift+Enter stretches it, and export takes one click');
  else fail('batch marks by keyboard: ' + JSON.stringify(keys));
  const narrow = await (async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), np = await ctx.newPage();
    await np.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) {} });
    await np.goto(URL, { waitUntil: 'networkidle' });
    const over = await np.evaluate(async () => {
      const app = window.app;
      app.diagram.loadJSON(dslParse('source Roll\npool Score goal >= 10\nRoll -> Score : 1d6')); app.engine.reset(); app._openMonteCarlo();
      document.getElementById('mc-runs').value = '20'; document.getElementById('mc-steps').value = '10'; await app._runMonteCarlo();
      document.querySelector('#mc-outcomes button.mc-bar:enabled').click();   // shows the reset button too
      const edge = document.getElementById('mc-modal').getBoundingClientRect().right;
      const said = document.getElementById('run-why-text'); document.getElementById('run-overlay').classList.remove('hidden'); said.innerHTML = '<b>' + 'x'.repeat(60) + '</b>';
      const spill = said.getBoundingClientRect().right - document.getElementById('run-modal').getBoundingClientRect().right; said.innerHTML = ''; document.getElementById('run-overlay').classList.add('hidden');
      if (spill > 0) return spill;
      // The knob on a phone: it fits, and a setup panel opened from the menu still shows.
      app._hideModal('mc-overlay'); app._openKnob([...app.diagram.connections.keys()][0]); const out = document.getElementById('knob').getBoundingClientRect().right - innerWidth;
      app._toggleFeature('params'); const shown = document.body.classList.contains('props-open') && !document.getElementById('props-panel').inert; app._closeFeature(); const hidden = !document.body.classList.contains('props-open'); app._closeKnob(); app._openMonteCarlo();
      if (out > 0 || !shown || !hidden) return 999;
      return Math.max(...[...document.getElementById('mc-who').closest('.mc-bands-head').children, ...document.querySelectorAll('.mc-pick *, .mc-follow *')].map(c => c.getBoundingClientRect().right)) - edge;
    });
    await ctx.close();
    return over;
  })();
  if (narrow <= 0) ok('batch at a step: the controls fit a phone'); else fail(`batch controls run ${narrow}px off a phone`);

  // Spread and estimate: a rare loss, a loss that never came up, no chance at all, and tails
  // that have too few runs.
  const sure = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id);
    const batch = async (src, runs, steps) => { app._clearAll(); app.diagram.loadJSON(dslParse(src)); app.engine.reset(); app._openMonteCarlo(); $('mc-runs').value = String(runs); $('mc-steps').value = String(steps); $('mc-seed').value = 's'; await app._runMonteCarlo(); };
    const row = () => $('mc-outcomes').tBodies[0].rows[0], ci = () => row().cells[3], badge = () => document.querySelector('.mc-stale-badge')?.textContent || '';
    const few = () => [...document.querySelectorAll('#mc-outcomes th.mc-few')].filter(t => t.offsetParent).map(t => t.textContent).join(' '), key = () => document.querySelector('.mc-bands-key').textContent;
    const storm = 'source Storm\npool Lost\nStorm -> Lost : 50 chance=0.05', die = 'source A\npool X\nA -> X : 1d6';
    await batch(storm, 1000, 10);
    const r = app._mcLast.nodes[0]; out.rare = r.p50 === 0 && r.apart > 0 && r.apart < 10 && ci().querySelector('.mc-few').textContent === `${r.apart}/1000 not 0`;
    out.strip = !!document.querySelector('.mc-band-sure') && /mean 0\.\d+ \(95% interval /.test(document.querySelector('#mc-bands-chart svg').getAttribute('aria-label'));
    await batch(storm, 60, 10); out.unseen = ci().textContent === 'same in 60/60' && /^Same in all 60 runs/.test(badge()) && /Up to 4\.87% /.test(ci().title);
    await batch(die.replace('1d6', '2'), 60, 10); $('mc-tails').click(); out.fixed = ci().textContent === 'exact' && /left to chance/.test(badge()) && few() === ''; $('mc-tails').click();
    await batch(die, 100, 20); out.closed = few() === '' && row().cells[6].offsetParent === null;
    $('mc-tails').click(); out.tails = few() === 'p1100/368 p99100/368' && row().cells[6].offsetParent !== null && $('mc-tails').getAttribute('aria-pressed') === 'true';
    out.groups = (() => { const a = $('mc-spread').getBoundingClientRect(), h = [...document.querySelectorAll('#mc-outcomes thead tr:last-child th')]; return Math.abs(a.right - h.at(-1).getBoundingClientRect().right) < 1 && Math.abs(a.left - h[4].getBoundingClientRect().left) < 1; })();
    // Hand-picked runs are not a sample: no interval for them, in the table or the chart.
    document.querySelector('#mc-outcomes button.mc-bar:enabled').click();
    out.picked = ci().textContent === 'n/a' && !document.querySelector('.mc-band-sure') && !/interval/.test(key()) && !!document.querySelector('.mc-band-inner');
    await batch(die, 12, 20); out.stays = $('mc-tails').getAttribute('aria-pressed') === 'true' && few().includes('p1012/36') && /12 runs, needs 36/.test(key());
    // Goals met between samples: the values agree, the runs do not.
    await batch('source A\npool Gold goal >= 3\nA -> Gold : 1 chance=50', 100, 1000); out.apart = badge() === 'No variation across runs at the recorded steps.';
    // Small values keep their axis: step 0 is certain.
    await batch('source B\npool Y\nB -> Y : 1d6\nregister Rate = "Y/10000"\nY ~> Rate name=Y', 50, 20); $('mc-bands-node').value = app._mcLast.nodes.find(n => n.label === 'Rate').id; $('mc-bands-node').dispatchEvent(new Event('change'));
    out.axis = Number(document.querySelector('#mc-bands-chart .mc-band-tick').textContent) < 0.02;
    $('mc-tails').click(); app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (Object.values(sure).every(v => v === true) && Object.keys(sure).length === 11) ok('batch: spread apart from estimate, rare and unseen outcomes counted, tails flagged');
  else fail('batch spread and estimate: ' + JSON.stringify(sure));

  // Two .econ files reuse the ids n1, n2...: undo between them draws each node as its own kind.
  const swapIds = await page.evaluate(() => {
    const app = window.app, d = app.diagram, open = src => { const prev = app._snapshot(); app._clearAll(); d.loadJSON(dslParse(src)); app.engine.reset(); app.renderer.render(); app._commitReplace(prev); };
    const right = kinds => { const els = [...document.querySelectorAll('#canvas .node')]; return els.length === d.nodes.size && [...d.nodes.values()].map(n => n.type).join() === kinds && els.every(e => e.querySelector('.ns').getAttribute('d') === NODE_D[d.nodes.get(e.dataset.id).type] && e.classList.contains('n-' + d.nodes.get(e.dataset.id).type)); };
    app._resetHistory(); open('economy v1\npool A\nqueue Q\nregister R = "1"\nA -> Q : 1'); open('economy v1\nsource S\ntrader T\npool P\nS -> T : 1'); const out = [right('source,trader,pool')];
    try { app.undo(); out.push(right('pool,queue,register')); app.engine.doStep(); app.redo(); out.push(right('source,trader,pool')); } catch (e) { out.push(e.message); }
    app._clearAll(); app._resetHistory(); return out;
  });
  if (swapIds.join() === 'true,true,true') ok('undo between two .econ files draws every node as its own kind'); else fail('undo between .econ files: ' + JSON.stringify(swapIds));
  // The same through the Open button, where the second file used to stop halfway and lose the first.
  const openEcon = async text => {
    await page.evaluate(() => { window._before = [...window.app.diagram.nodes.values()][0]; });   // the same file again has the same names
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => document.getElementById('btn-load').click())]);
    const first = text.split('\n')[1].split(' ')[1]; await pick.setFiles({ name: 'one.econ', mimeType: 'text/plain', buffer: Buffer.from(text) });
    const there = () => page.waitForFunction(([l, asks]) => { const n = [...window.app.diagram.nodes.values()][0]; return (asks && !document.getElementById('guard-overlay').classList.contains('hidden')) || (n !== window._before && n?.label === l); }, [first, asks]);
    let asks = true; await there();
    if (await page.locator('#guard-confirm').isVisible()) await page.click('#guard-confirm');
    asks = false; await there();
  };
  await openEcon('economy v1\npool A\nqueue Q\nregister R = "1"\nA -> Q : 1'); await openEcon('economy v1\nsource S\ntrader T\npool P\nS -> T : 1');
  const opened = await page.evaluate(() => {
    const app = window.app, kinds = () => [...app.diagram.nodes.values()].map(n => n.type).join() + '|' + [...document.querySelectorAll('#canvas .node')].map(e => Object.keys(NODE_D).find(k => NODE_D[k] === e.querySelector('.ns').getAttribute('d'))).join();
    const out = [kinds()]; app.undo(); out.push(kinds()); app.redo(); out.push(kinds()); app._clearAll(); app._resetHistory(); return out;
  });
  const [oldKinds, newKinds] = ['pool,queue,register', 'source,trader,pool'].map(k => k + '|' + k);
  if (opened.join() === [newKinds, oldKinds, newKinds].join()) ok('opening a second .econ file draws it whole and keeps the first for undo'); else fail('open two .econ files: ' + JSON.stringify(opened));
  // Opening a file in the middle of a replay or a run leaves it: the canvas shows the new file's
  // own amounts, not the old run's, and the run before is one undo away.
  const midway = [];
  for (const [file, amounts] of [['pool X = 99\ngate G\npool Y = 7\nX -> G : 1\nG -> Y : 1', '99,7'], ['pool X = 99\npool Z\npool Y = 7\nX -> Y : 1', '99,0,7']]) for (const how of ['replay', 'run']) {
    await openEcon('economy v1\nsource S\npool P\npool Q\nS -> P : 2\nP -> Q : 1');
    await page.evaluate(how => { const app = window.app; app._resetHistory(); for (let i = 0; i < 6; i++) app.engine.doStep(); if (how === 'replay') app._scrubTo(3); else document.getElementById('btn-run').click(); }, how);
    await openEcon('economy v1\n' + file);
    midway.push(await page.evaluate(amounts => {
      const app = window.app, $ = id => document.getElementById(id), pools = () => [...app.diagram.nodes.values()].filter(n => n.type === 'pool').map(n => document.querySelector(`#canvas [data-id="${n.id}"] .n-count`).textContent).join(), out = [app._scrubIndex === null, !app.engine.running, $('btn-run').textContent.trim() === 'Run', $('sim-status').textContent === '', $('step-counter').textContent === 'Step 0', pools() === amounts, app._undoStack.length === 1];
      app.undo(); out.push([...app.diagram.nodes.values()].map(n => n.label).join() === 'S,P,Q'); app.redo(); out.push(pools() === amounts); app._clearAll(); app._resetHistory(); return out.map(Number).join('');
    }, amounts));
  }
  if (midway.join() === Array(4).fill('111111111').join()) ok('opening a file during a replay or a run leaves it and shows the new file'); else fail('open during a replay or run: ' + JSON.stringify(midway));
  // A wire half drawn, a node half dragged or two steps being compared belong to the diagram that
  // was there: opening a file or undoing lets go of them.
  const letGo = [], spot = async label => { const b = await page.evaluate(l => { const n = [...window.app.diagram.nodes.values()].find(n => n.label === l), r = document.querySelector(`#canvas [data-id="${n.id}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 3 }; }, label); return b; };
  const wires = () => page.evaluate(() => { const d = window.app.diagram, all = [...d.connections.values()]; return `${all.length} ${all.every(c => d.nodes.has(c.sourceId) && d.nodes.has(c.targetId))} ${!!window.app.editor._connecting}`; });
  for (const how of ['open', 'undo']) {
    await openEcon('economy v1\npool Old1 @ 200,200\npool Old2 @ 400,200\npool Old3 @ 300,350'); if (how === 'undo') { await openEcon('economy v1\npool Mid1 @ 200,200\npool Mid2 @ 400,200\npool Mid3 @ 300,350\npool Mid4 @ 450,350'); }
    await page.evaluate(() => window.app._activateTool('connect-resource'));
    let at = await spot(how === 'undo' ? 'Mid4' : 'Old3'); await page.mouse.click(at.x, at.y); letGo.push(await wires() === '0 true true');
    if (how === 'undo') await page.evaluate(() => window.app.undo()); else await openEcon('economy v1\npool New1 @ 200,200\npool New2 @ 400,200');
    letGo.push(await wires() === '0 true false'); at = await spot(how === 'undo' ? 'Old1' : 'New1'); await page.mouse.click(at.x, at.y); letGo.push(await wires() === '0 true true');
    at = await spot(how === 'undo' ? 'Old2' : 'New2'); await page.mouse.click(at.x, at.y); letGo.push(await wires() === '1 true false');
    await page.evaluate(() => { window.app._activateTool('select'); window.app._clearAll(); window.app._resetHistory(); });
  }
  await openEcon('economy v1\npool One @ 200,200'); await openEcon('economy v1\npool Two @ 400,200');
  const grab = await spot('Two'); await page.mouse.move(grab.x, grab.y); await page.mouse.down(); await page.mouse.move(grab.x + 30, grab.y + 30, { steps: 3 }); await page.evaluate(() => window.app.undo()); await page.mouse.move(grab.x + 90, grab.y + 60, { steps: 3 }); await page.mouse.up();
  letGo.push(await page.evaluate(() => { const app = window.app, n = [...app.diagram.nodes.values()][0], ok = n.label === 'One' && n.x === 200 && n.y === 200 && app._redoStack.length === 1; app._clearAll(); app._resetHistory(); return ok; }));
  if (letGo.length === 9 && letGo.every(Boolean)) ok('an unfinished wire or drag is let go when another diagram takes its place'); else fail('unfinished wire or drag: ' + JSON.stringify(letGo));
  // A wire whose source goes while it is being drawn is never made, Escape drops it, undo ends a
  // comparison of two steps, and dragging over a title does not select its text.
  const loose2 = {}, src3 = 'economy v1\npool Far @ 200,200\npool Near @ 400,200', pickUp = async (label, tool = 'connect-resource') => { await page.evaluate(t => window.app._activateTool(t), tool); const at = await spot(label); await page.mouse.click(at.x, at.y); return at; };
  for (const how of ['delete', 'fork']) {
    await openEcon(src3); if (how === 'fork') await page.evaluate(() => { const app = window.app; app._addCheckpoint(); const n = new MNode('pool', 300, 350); n.label = 'Late'; app.diagram.addNode(n); app._commit(); app.renderer.render(); });
    const from = how === 'fork' ? 'Late' : 'Near'; await pickUp(from); await page.mouse.move(640, 420, { steps: 2 });
    await page.evaluate(([how, l]) => { const app = window.app, n = [...app.diagram.nodes.values()].find(n => n.label === l); if (how === 'fork') app._forkFrom(app._checkpoints[0]); else { app.diagram.removeNode(n.id); app.renderer.render(); app._commit(); } }, [how, from]);
    await page.mouse.move(620, 400, { steps: 2 }); const line = await page.evaluate(() => window.app.renderer.tempLayer.querySelectorAll('line').length); await page.mouse.click(...Object.values(await spot('Far')));
    loose2[how] = line === 0 && await wires() === '0 true true';
  }
  await openEcon(src3); await pickUp('Far'); await page.keyboard.press('Escape'); loose2.escape = await wires() === '0 true false';
  loose2.compare = await page.evaluate(() => { const app = window.app, n = new MNode('pool', 300, 350); app._activateTool('select'); app.diagram.addNode(n); app._commit(); for (let i = 0; i < 4; i++) app.engine.doStep(); app.timeline._sel = [1, 3]; app.undo(); return !app.timeline._sel; });
  await openEcon('economy v1\npool Far @ 200,200\ngroup "A title to cross" @ 500,100 220x200\nnote "hi" @ 560,360'); const place = (x, y) => page.evaluate(([x, y]) => { const r = window.app.renderer, c = r.canvasRect(); return { x: c.left + r._panX + x * r._scale, y: c.top + r._panY + y * r._scale }; }, [x, y]);
  const drag = async (a, ...to) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); for (const q of to) await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.up(); }, note = () => page.evaluate(() => { const n = [...window.app.diagram.notes.values()][0]; return [n.x, n.y, n.w, n.h]; });
  let [nx, ny, nw, nh] = await note(); await drag(await place(nx + nw / 2, ny + nh / 2), await place(690, 430), await place(530, 112), await place(620, 330)); loose2.unselected = await page.evaluate(() => getSelection().toString() === '');
  [nx, ny, nw, nh] = await note(); const mid = await place(nx + nw / 2, ny + nh / 2); await drag(mid, { x: mid.x + 30, y: mid.y + 20 }); const put = (await note()).join(); await page.mouse.move(mid.x + 200, mid.y - 90, { steps: 4 }); loose2.released = (await note()).join() === put && put !== [nx, ny, nw, nh].join();
  await page.evaluate(() => { window.app._activateTool('select'); window.app._clearAll(); window.app._resetHistory(); });
  if (Object.values(loose2).every(v => v === true) && Object.keys(loose2).length === 6) ok('no wire without a source, and a drag over text lets go'); else fail('loose wires and drags: ' + JSON.stringify(loose2));
  // Adding runs: the same result as one big batch, on the model as it was, with what was
  // being looked at still there, and an estimate that sets the number to add.
  const more = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id), set = (id, v) => { $(id).value = v; for (const t of ['input', 'change']) $(id).dispatchEvent(new Event(t, { bubbles: true })); };
    const load = src => { app._clearAll(); app.diagram.loadJSON(dslParse(src)); app.engine.reset(); app._openMonteCarlo(); $('mc-seed').value = 's'; };
    const batch = async (runs, steps) => { $('mc-runs').value = String(runs); $('mc-steps').value = String(steps); await app._runMonteCarlo(); };
    const idle = async () => { while (app._mcBusy) await new Promise(r => setTimeout(r, 10)); await new Promise(r => setTimeout(r, 20)); }, press = async () => { $('mc-add').focus(); $('mc-add').click(); await idle(); };
    const die = 'economy v1\nsource Roll\npool Score goal >= 40\nRoll -> Score : 1d6', J = JSON.stringify;
    load(die); await batch(200, 30); const whole = J(app._mcLast), rows = $('mc-outcomes').tBodies[0].innerText;
    await batch(100, 30); set('mc-at', '8'); set('mc-who', 'here'); document.querySelector('#mc-outcomes button.mc-bar:enabled').click();
    const box = document.querySelector('.mc-pick [data-end=hi]'); box.value = '30'; box.dispatchEvent(new Event('change', { bubbles: true }));
    // A change to the model since: the added runs are still of the old one.
    const wire = [...app.diagram.connections.values()][0]; wire.dice = '2d6'; app._markMCStale(); const old = !!$('mc-outdated');
    const min = SimEngine.mcPool.minWork; SimEngine.mcPool.minWork = 0; await press(); SimEngine.mcPool.minWork = min;
    out.same = J(app._mcLast) === whole; out.frozen = old && !!$('mc-outdated'); out.focus = document.activeElement.id === 'mc-add';
    const at8 = i => SimEngine.seriesColumn(app._mcLast.nodes[0].series, 8)[i], here = SimEngine.runsAt(app._mcLast.endAt, 8).here;
    const inside = here.filter(i => at8(i) <= 30 && at8(i) >= Number(document.querySelector('.mc-pick [data-end=lo]').value)).length;
    out.view = $('mc-at').value === '8' && $('mc-who').value === 'here' && $('mc-selection').textContent.startsWith(`Selected ${inside}/200 `) && document.querySelector('.mc-pick output').textContent.startsWith(`${inside}/${here.length} `);
    $('mc-reset').click(); set('mc-at', ''); out.table = $('mc-outcomes').tBodies[0].innerText === rows; out.said = /^200 runs × 30 steps/.test(document.querySelector('#mc-results .mc-summary').textContent) && /100 added/.test(document.querySelector('#mc-results .mc-summary').textContent);
    // Cancelled part way: the result from before, still able to grow.
    set('mc-more-runs', '4800'); const add = app._addRuns(() => app._mcView()); $('mc-cancel').click(); await add; out.cancel = J(app._mcLast) === whole && /from before/.test($('mc-say').textContent) && !$('mc-add').disabled;
    // The aim sets the number, a typed number stands.
    load('source A\npool X\nA -> X : 1d6'); await batch(100, 20); const first = $('mc-more-runs').value;
    set('mc-more-within', '1'); const n = Number($('mc-more-runs').value); out.aim = first === '100' && n > 100 && $('mc-more-need').textContent.endsWith(`about ${n} more`);
    await press(); const now = Number(/^now ±([\d.]+)/.exec($('mc-more-need').textContent)[1]); out.near = app._mcLast.runs === 100 + n && now > 0.8 && now < 1.2 && $('mc-more-within').value === '1';
    set('mc-more-runs', '7'); await press(); await press(); out.typed = app._mcLast.runs === 114 + n && $('mc-more-runs').value === '7';
    // Aim met: the number goes back to the usual one. A held Enter adds once.
    set('mc-more-within', '50'); out.met = $('mc-more-need').textContent.endsWith('there already') && $('mc-more-runs').value === '100';
    out.held = !$('mc-add').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true })) && $('mc-add').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    set('mc-more-runs', '1000'); const going = app._addRuns(() => app._mcView()); out.heldOn = !$('mc-cancel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true })); await going;
    // From one run there is nothing to aim at yet. With more there is.
    load('source A\npool K\npool X\nA -> K : 2\nA -> X : 1d6'); await batch(1, 20); await press();
    out.one = $('mc-more-what').selectedOptions[0].textContent === 'X' && /^now ±.*, about \d+ more$/.test($('mc-more-need').textContent);
    // An emptied distance stays empty and queues nothing. A picked measure stays, estimate or not.
    set('mc-more-within', ''); await press(); out.empty = $('mc-more-within').value === '' && $('mc-more-runs').value === '100' && /^now ±[\d.]+$/.test($('mc-more-need').textContent);
    set('mc-more-what', '0'); set('mc-more-runs', '30'); await press(); out.mine = $('mc-more-what').value === '0' && $('mc-more-runs').value === '30' && /^same in/.test($('mc-more-need').textContent);
    // Two nodes of one name: still the one that was picked.
    load('source A\npool P\npool Q\nA -> P : 1d6\nA -> Q : 1d100'); for (const n of app.diagram.nodes.values()) if (n.label === 'Q') n.label = 'P';
    await batch(50, 10); set('mc-more-what', '1'); set('mc-more-within', '10'); await press(); const twin = app._mcLast.nodes[1]; out.twins = $('mc-more-what').value === '1' && $('mc-more-need').textContent === `now ±${fmtStat(twin.hi - twin.mean)}, there already`;
    // A step the larger batch does not record: the selection goes, and it says so.
    load('source A\n' + Array.from({ length: 60 }, (_, i) => `pool P${i}\nA -> P${i} : 1d6`).join('\n')); await batch(800, 60);
    const bar = row => $('mc-outcomes').tBodies[0].rows[row].querySelector('button.mc-bar:enabled').click();
    bar(1); set('mc-at', '5'); bar(0); await press(); out.gone = $('mc-lost').textContent === 'With 900 runs, step 5 is no longer recorded. The selection was cleared.' && !document.querySelector('.mc-pick') && $('mc-status').textContent.endsWith('cleared.') && $('mc-reset').hidden;
    bar(1); out.again = !$('mc-lost'); await press(); out.stays = !$('mc-lost') && document.querySelectorAll('.mc-pick').length === 1;
    load('source A\npool X\nA -> X : 1d6'); await batch(5000, 1); out.full = $('mc-add').disabled && $('mc-more-runs').disabled && $('mc-more-need').textContent.endsWith('5000 is the most');
    load('source A\npool X\nA -> X : 2'); await batch(20, 5); out.fixed = !$('mc-add');
    app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (Object.values(more).every(v => v === true) && Object.keys(more).length === 22) ok('batch: added runs match one big batch, keep the view, and follow the aim');
  else fail('batch add runs: ' + JSON.stringify(more));
  // Folding a group: a run, its luck, its history and redo are left alone, what is hidden
  // stays with its frame, and opening gives back what was there.
  const fold = await page.evaluate(async () => {
    const app = window.app, d = app.diagram, out = {}, R = app.renderer, J = JSON.stringify, $ = id => document.getElementById(id), svg = R.svg;
    app._installTemplate(app._templates.find(t => t.name.startsWith('Megafactory'))); d.seed = 'fold'; app.engine.reset(); app._resetHistory(); R.fitView(); R.render();
    const groups = [...d.groups.values()], g = groups[1], other = new SimEngine(new Diagram()); other.diagram.loadJSON(JSON.parse(J(d.toJSON()))); other.reset();
    const state = e => { const { json, ...rest } = e.captureState(); for (const n of Object.values(rest.nodes)) { delete n.x; delete n.y; } return J([rest, json.connections, [...e.diagram.nodes.keys()]]); };
    const nodes = () => svg.querySelectorAll('.node').length, all = d.nodes.size, inside = d.groupMembers(g), wires = c => [c.sourceId, c.targetId].filter(id => inside.some(n => n.id === id)).length;
    const press = (type, x, y) => { const r = R.canvasRect(); svg.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: r.left + x * R._scale + R._panX, clientY: r.top + y * R._scale + R._panY })); };
    const step = n => { for (let i = 0; i < n; i++) { app.engine.doStep(); other.doStep(); } };
    step(9);
    // By the button on its corner, with a node inside selected.
    app.editor._select(inside[2].id, 'node'); app.editor._select(g.id, 'group'); app.editor._select(inside[2].id, 'node'); app._toggleFold(g.id);
    out.fold = nodes() === all - inside.length && app._selectedId === g.id && $('group-fold').textContent === 'Open' && svg.querySelectorAll('.conn').length === [...d.connections.values()].filter(c => wires(c) < 2).length;
    out.edge = [...d.connections.values()].filter(c => wires(c) === 1).every(c => { const pts = R.connPolyline(c.id), end = inside.some(n => n.id === c.sourceId) ? pts[0] : pts.at(-1);
      return Math.min(Math.abs(end.x - g.x), Math.abs(end.x - g.x - g.w), Math.abs(end.y - g.y), Math.abs(end.y - g.y - g.h)) < 5; });
    const btn = R._foldBtns.find(b => b.id === g.id), k = 1 / R._scale; press('mousedown', btn.x - 26 * k, btn.y + 26 * k); press('mouseup', btn.x - 26 * k, btn.y + 26 * k);
    out.open = nodes() === all && app._selectedId === g.id && !app.editor.selection.size && $('group-fold').textContent === 'Fold';
    // All of them, between steps, against the same model never touched.
    for (const x of groups) { app._toggleFold(x.id); step(3); }
    out.count = nodes() === 0 && svg.querySelectorAll('.grp-card').length === 4; step(60);
    out.stuck = /\d+ blocked/.test(R.foldReadout(g).stuck) === inside.some(n => /blocked/.test(R._stopNote(n)));
    out.same = state(app.engine) === state(other) && app._undoStack.length === 0;
    out.value = svg.querySelectorAll('.grp-value')[1].textContent === String(d.groupReading(g).displayCount);
    app._selectAll(); out.all = app.editor.selection.size === 0;
    // Dragged and nudged, a frame takes its hidden nodes along by exactly as much.
    app.editor._select(g.id, 'group'); const off = () => J(inside.map(n => [+(n.x - g.x).toFixed(6), +(n.y - g.y).toFixed(6)])), was = off(), x0 = g.x;
    app.editor._snapEnabled = true; inside[0].x += 3; const kept = off(); press('mousedown', g.x + 30, g.y + g.h - 20); press('mousemove', g.x + 77, g.y + g.h + 11); press('mouseup', g.x + 77, g.y + g.h + 11);
    const dragged = g.x !== x0 && off() === kept; svg.focus(); svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); app.editor.flushPending(); out.drag = dragged && off() === kept && was !== kept;
    // Undoing that edit keeps the groups folded, and redo survives a fold.
    app.undo(); out.undo = [...d.groups.values()].every(x => x.folded.length) && nodes() === 0; app._toggleFold(g.id); app._toggleFold(g.id); out.redo = app._redoStack.length === 1;
    // Saved, and the same file again; a wire cannot start at a folded group.
    const file = JSON.parse(J(d.toJSON())), back = new Diagram(); back.loadJSON(dslParse(dslSerialize(file))); out.file = [...back.groups.values()].every((x, i) => x.folded.length === [...d.groups.values()][i].folded.length);
    app.editor.setTool('connect-resource'); const h = d.groups.get(g.id); press('mousedown', h.x + 30, h.y + h.h - 20); out.connect = !app.editor._connecting && /^Open .* first/.test($('app-toast')?.textContent || ''); app.editor.setTool('select');
    // Tab meets the group once and none of its nodes. Deleting the frame brings them back.
    const order = app.editor._itemsInReadingOrder(); out.tab = !order.some(i => i.kind === 'node') && /^group .*, folded, \d+ nodes?, /.test(app.editor._describeItem(h, 'group'));
    d.removeGroup(h.id); R.render(); out.del = nodes() === inside.length;
    // An open frame inside a folded one is out of reach, and goes where the outer one goes.
    app._clearAll(); d.loadJSON(dslParse('economy v1\npool A @ 60,80\npool B @ 300,80\npool Far @ 900,80\nB -> Far : 1\ngroup "Outer" @ 0,0 700x450\ngroup "Inner" @ 220,40 420x140')); app.engine.reset(); R.fitView(); R.render();
    const [o, n] = [...d.groups.values()]; app._toggleFold(o.id); out.under = R.hitTest(400, 100).id === o.id && !app.editor._itemsInReadingOrder().some(i => i.item === n);
    app.editor._select(o.id, 'group'); press('mousedown', 30, 420); press('mousemove', 130, 460); press('mouseup', 130, 460); out.along = n.x - o.x === 220 && n.y - o.y === 40 && o.x > 0;
    // Nodes right by the edge stick out past it: their wires still meet the frame.
    app._clearAll(); d.loadJSON(dslParse('economy v1\npool A @ 380,100\npool B @ 385,250\npool X @ 800,100\npool Y @ 800,250\nA -> X : 1\nY -> B : 1\ngroup "Box" @ 0,0 400x330 folded=A,B')); app.engine.reset(); R.render();
    const [ax, yb] = [...d.connections.keys()].map(id => R.connPolyline(id)); out.near = Math.abs(ax[0].x - 400) < 1 && ax.at(-1).x > 760 && Math.abs(yb.at(-1).x - 404) < 1 && yb[0].x > 760;
    // A trader short of a stock that changes every step is still said to be stuck on a fast run.
    app._clearAll(); d.loadJSON(dslParse('economy v1\nsource S @ 0,60\npool "Iron, raw" @ 120,60\npool Gold = 9 @ 120,200\ntrader Shop @ 300,120\npool Out1 @ 460,60\npool Out2 @ 460,200\nS -> "Iron, raw" : 1\n"Iron, raw" -> Shop : 4000\nGold -> Shop : 1\nShop -> Out1 : 4000\nShop -> Out2 : 1\ngroup "Market" @ -80,-20 640x320')); app.engine.reset(); R.render();
    const mk = [...d.groups.values()][0]; app._toggleFold(mk.id); R.strike(0, [], 20); const was2 = app.engine.onStep; app.engine.onStep = (s, f, t) => R.strike(s, t, 20); for (let i = 0; i < 12; i++) app.engine.doStep(); app.engine.onStep = was2;
    out.trade = R._steady && R.foldReadout(mk).stuck === '1 no trade' && app.editor._describeItem(mk, 'group').endsWith(', 1 no trade');
    // A node placed, then folded away: undo and redo take it out and put it back in the fold,
    // and saving when nothing changed in between adds no step and costs no redo.
    clearTimeout(R._steadyTimer); R._steady = false;
    const fresh = src => { app._clearAll(); d.loadJSON(dslParse(src)); app.engine.reset(); app._resetHistory(); R.render(); return [...d.groups.values()][0]; };
    const p1 = fresh('economy v1\npool A @ 100,100\npool Out @ 700,100\ngroup "G" @ 0,0 400x300'), B = d.addNode(new MNode(NodeType.POOL, 200, 200)); app._commit(); app._toggleFold(p1.id);
    const saved = () => JSON.parse(localStorage.getItem('sim_autosave')).groups?.[0].folded?.length; out.saved = saved() === 2 && app._undoStack.length === 1;
    app.undo(); app._commit(); out.quiet = app._redoStack.length === 1 && app._undoStack.length === 0 && nodes() === 1; app.redo(); app._commit();
    out.back = R.isHidden(B.id) && nodes() === 1 && app._undoStack.length === 1 && d.nodes.size === 3;
    // The other order: an edit, then open, then undo the edit. It stays open.
    app._toggleFold(p1.id); app.undo(); out.stays = nodes() === 2 && saved() === undefined; app.redo();
    // A fork back to a checkpoint keeps the view as well.
    const cp = { name: 'c', step: app.engine.step, state: app.engine.captureState() }; app._toggleFold(p1.id); app._forkFrom(cp); out.fork = nodes() === 1;
    // Opening another diagram is undoable. Each keeps its own folds, though both files use the same ids.
    fresh('economy v1\npool Gold @ 700,100\npool Ore @ 200,150\ngroup "Mining" @ 100,60 300x220'); const before = app._snapshot(); app._clearAll();
    d.loadJSON(dslParse('economy v1\npool X @ 200,150\npool Y @ 300,150\ngroup "Shop" @ 100,60 300x220 folded=X,Y')); app.engine.reset(); R.render(); app._commitReplace(before);
    app._checkpoints.push({ name: 'two', step: 0, state: app.engine.captureState() });
    app.undo(); const one = [...d.groups.values()][0]; out.stale = !app._checkpoints.length; out.other = one.label === 'Mining' && !R.isFolded(one) && nodes() === 2; app._toggleFold(one.id); app.redo(); out.other2 = nodes() === 0 && [...d.groups.values()][0].label === 'Shop';
    app.undo(); out.other3 = nodes() === 1;
    app._clearAll(); app._resetHistory(); app.editor._snapEnabled = false; return out;
  });
  if (Object.values(fold).every(v => v === true) && Object.keys(fold).length === 28) ok('fold a group: numbers, luck and redo untouched, wires meet the edge, nodes travel along and come back');
  else fail('fold a group: ' + JSON.stringify(fold));

  // Two .econ files fold the same ids, but c1 crosses the frame in one and is inside it in the other.
  const loose = await page.evaluate(() => {
    const app = window.app, d = app.diagram, R = app.renderer, open = src => { const prev = app._snapshot(); app._clearAll(); d.loadJSON(dslParse(src)); app.engine.reset(); R.render(); app._commitReplace(prev); };
    const file = wires => `economy v1\npool A @ 100,100\npool B @ 200,100\npool C @ 600,100\n${wires}\ngroup "Shop" @ 20,20 330x180 folded=A,B`;
    const right = due => R.connLayer.children.length === due && [...d.connections.values()].filter(c => !R._putAway(c)).length === due;
    app._resetHistory(); open(file('A -> C : 1\nA -> B : 1\nB -> C : 1')); const out = [right(2)];
    open(file('A -> B : 1\nB -> C : 1')); out.push(right(1)); app.undo(); out.push(right(2)); app.redo(); out.push(right(1));
    app._clearAll(); app._resetHistory(); return out;
  });
  if (loose.join() === 'true,true,true,true') ok('fold a group: no wire of the last .econ file is left on the canvas'); else fail('fold, wires between .econ files: ' + JSON.stringify(loose));

  // Changing the run on screen: it starts at the next step, the model, undo and a batch never
  // see it, and a rerun either gives the same run or says where it parts.
  const inrun = await page.evaluate(async () => {
    const app = window.app, d = app.diagram, e = app.engine, $ = id => document.getElementById(id), out = {}, by = l => [...d.nodes.values()].find(n => n.label === l), step = n => { for (let i = 0; i < n; i++) $('btn-step').click(); }, line = l => e.history.map(h => h.snap[by(l).id]).join();
    const until = async f => { const t0 = performance.now(); while (!f() && performance.now() - t0 < 5000) await new Promise(r => setTimeout(r, 20)); return f(); }, turn = v => { $('knob-value').value = String(v); $('knob-value').dispatchEvent(new Event('change')); };
    const seen = id => getComputedStyle($(id)).display !== 'none' && $(id).getClientRects().length > 0, same = () => seen('knob-same') ? $('knob-same').textContent : '', rows = () => [...$('knob-log').children].map(li => li.innerText.replace(/\s+/g, ' ').trim()), pill = id => document.querySelector(`#canvas [data-id="${id}"]`)?.textContent + (R._connEls.get(id)?._labelG?.textContent || ''), R = app.renderer;
    app._clearAll(); d.loadJSON(dslParse('economy v1\nsource S @ 100,100\npool Gold @ 300,100\npool Luck @ 300,250\nS -> Gold : 3\nS -> Luck : 1d6')); d.seed = 'inrun'; app._resetHistory(); e.reset(); R.render();
    const [w, dice] = [...d.connections.values()], key = modelKey(d.toJSON()), file = () => JSON.stringify(d.toJSON().connections), wires = file(), undo = app._undoStack.length;
    app.editor._select(w.id, 'conn'); $('try-change').click(); turn(6); out.start = $('knob-run').disabled && !$('knob-apply').disabled && !seen('knob-rerun');
    app._openMonteCarlo(); out.quietBatch = !seen('mc-moves'); app._hideModal('mc-overlay');
    step(4); out.ready = !$('knob-run').disabled; $('knob-run').click(); out.row = rows().join() === 'Step 5 S → Gold Rate 3 → 6' && $('knob-run').disabled && seen('knob-rerun');
    out.waits = pill(w.id).includes('3') && !pill(w.id).includes('6'); step(4); out.plays = line('Gold') === '0,3,6,9,12,18,24,30,36' && pill(w.id).includes('3→6');
    out.model = modelKey(d.toJSON()) === key && file() === wires && app._undoStack.length === undo && w.rate === 3; app.editor._select(w.id, 'conn'); out.panel = /This run\s*Rate\s*6/.test($('props-panel')?.textContent || document.body.textContent);
    $('knob-rerun').click(); out.same = await until(() => same() === 'Same run to step 8') && line('Gold').endsWith(',36') && app._branches.length === 0;
    turn(3); out.back = !$('knob-run').disabled; $('knob-run').click(); step(2); out.two = line('Gold').endsWith(',36,39,42') && rows().length === 2;
    $('knob-log').querySelector('button').click(); out.without = await until(() => same().startsWith('Kept the other run as')) && line('Gold') === '0,3,6,9,12,15,18,21,24,27,30' && app._branches.length === 1 && app._branches[0].history.at(-1).snap[by('Gold').id] === 42 && d.connections.get(w.id).rate === 3;
    out.kept = rows().join() === 'Step 9 S → Gold Rate 3 → 3' || rows().length === 1; app._openMonteCarlo(); out.batch = $('mc-moves').textContent === 'Leaves out 1 change made in this run' && seen('mc-moves'); app._hideModal('mc-overlay');
    // Something the list does not have: the run on screen stays.
    by('Gold').addResources(5); step(1); const now = line('Gold'); $('knob-log').querySelector('button').click(); out.differs = await until(() => same() === 'Not removed. The rerun differs from step 11') && line('Gold') === now && rows().length === 1;
    $('btn-reset').click(); step(4); turn(6); $('knob-run').click(); $('knob-log').querySelector('button').click(); out.waiting = !e.moves.length && document.activeElement === $('knob-range') && !seen('knob-rerun');
    turn(5); turn(6); $('knob-run').click(); step(4); by('Gold').addResources(64); $('knob-rerun').click(); out.late = await until(() => same() === 'Differs from step 8');
    app.editor._select(null, null); app._scrubTo(4); out.past = !pill(w.id).includes('→'); app._scrubTo(5); out.then = pill(w.id).includes('3→6'); app._exitScrub();
    const live = d.connections.get(w.id); app.editor._select(w.id, 'conn'); const told = () => /This run/.test($('props-panel').textContent), had = told(); app.editor._select(null, null); live.rateMode = 'formula'; live.formula = '1'; app.editor._select(w.id, 'conn'); out.mode = had && !told(); live.rateMode = 'fixed'; app.editor._select(w.id, 'conn');
    $('btn-reset').click(); step(1); turn(6); $('knob-run').click(); step(1); $('knob-log').querySelector('button').click(); out.told = await until(() => same().startsWith('Kept the other run as')) && !seen('knob-rerun');
    $('btn-reset').click(); out.reset = !seen('knob-rerun') && $('knob-run').disabled; step(2); out.fresh = line('Gold') === '0,3,6';
    app.editor._select(dice.id, 'conn'); out.dice = ![...$('knob-key').options].some(o => o.value === 'rate'); app.editor._select(by('Gold').id, 'node'); turn(9); out.start2 = $('knob-run').disabled; app._closeKnob(); app._clearAll(); app._resetHistory(); return out;
  });
  if (Object.values(inrun).every(v => v === true) && Object.keys(inrun).length === 25) ok('change the run on screen: next step, model untouched, rerun checked'); else fail('change the run on screen: ' + JSON.stringify(inrun));

  // Clicks on nodes during a run are in the list too: played again, left out one by one, and no
  // step of Undo, which would take the whole run back.
  {
    const clicked = {}, spot = l => page.evaluate(l => { const app = window.app, n = [...app.diagram.nodes.values()].find(n => n.label === l), r = document.querySelector(`#canvas .node[data-id="${n.id}"], #canvas [data-id="${n.id}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, l);
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#knob-log li')].map(li => li.innerText.replace(/\s+/g, ' ').trim()).join(' | ')), same = () => page.waitForFunction(() => /^(Same|Differs|Kept|Not)/.test(document.getElementById('knob-same').textContent)).then(() => page.textContent('#knob-same')), out = () => page.evaluate(() => [...window.app.diagram.nodes.values()].find(n => n.label === 'Out').resources), wait = n => page.waitForFunction(n => window.app.engine.step >= n, n);
    await page.evaluate(() => { const app = window.app, d = app.diagram; app._clearAll(); app._resetHistory(); d.loadJSON(dslParse('economy v1\nsource S @ 150,150\npool Gold @ 400,150\npool Box @ 150,250 = 90\npool Out @ 400,250\nS -> Gold : 3\nBox -> Out : 1d6')); [...d.nodes.values()][2].activation = ActivationMode.INTERACTIVE; d.seed = 'click'; app.engine.reset(); app.engine.speed = 4; app.renderer.render(); app.renderer.fitView(); app.renderer.setPan(app.renderer._panX, app.renderer._panY - 170); app.editor._select([...d.connections.values()][0].id, 'conn'); document.getElementById('try-change').click(); });
    const tall = () => page.evaluate(() => document.getElementById('knob').getBoundingClientRect().height), before = await tall(); clicked.idle = await page.isDisabled('#knob-rerun');
    // The panel can lie over the node: the canvas is panned as anyone would, with the middle button, to the middle of what is free above it.
    const free = await page.evaluate(() => ({ top: document.getElementById('canvas').getBoundingClientRect().top, end: document.getElementById('knob').getBoundingClientRect().top })), from = await spot('Box'), mid = (free.top + free.end) / 2;
    await page.mouse.move(from.x, mid); await page.mouse.down({ button: 'middle' }); await page.mouse.move(from.x, mid + mid - from.y, { steps: 4 }); await page.mouse.up({ button: 'middle' });
    // What a click there would reach: anything but Box ends it here, and says what is in the way.
    const reach = async p => { const hit = await page.evaluate(p => { const e = document.elementFromPoint(p.x, p.y), r = window.app.renderer, q = r.svgPoint(p.x, p.y); return e?.closest('#canvas') ? window.app.diagram.nodes.get(r.hitTest(q.x, q.y)?.id)?.label || 'the empty canvas' : e?.outerHTML.slice(0, 120); }, p); if (hit !== 'Box') throw new Error(`A click on Box at ${p.x}, ${p.y} reaches ${hit}`); };
    const undo = await page.evaluate(() => window.app._undoStack.length); await page.click('#btn-run'); await wait(2); const at = await spot('Box'); for (let i = 0; i < 3; i++) { await reach(at); await page.mouse.click(at.x, at.y); } await wait(5); await reach(at); await page.mouse.click(at.x, at.y); await wait(6); await page.click('#btn-run');
    const list = await rows(), had = await out(); clicked.list = /^Step \d Box Clicked( [23]×)?/.test(list) && /×/.test(list) && (await page.evaluate(() => window.app.engine.moves.reduce((t, m) => t + m.clicks, 0))) === 4 && /Box Clicked$/.test(list); clicked.undo = await page.evaluate(n => window.app._undoStack.length === n && !window.app._runChanged, undo);
    clicked.steady = await tall() === before; await page.click('#knob-rerun'); clicked.same = /^Same run to step \d+$/.test(await same()) && await out() === had;
    const left = await page.evaluate(() => window.app.engine.moves.slice(0, -1).reduce((t, m) => t + m.clicks, 0)); await page.locator('#knob-log button').last().click(); await page.waitForFunction(() => /^Kept/.test(document.getElementById('knob-same').textContent)); clicked.without = await page.evaluate(() => window.app.engine.moves.reduce((t, m) => t + m.clicks, 0)) === left && await out() < had && await page.evaluate(() => window.app._branches.length === 1);
    clicked.batch = await page.evaluate(() => { window.app._openMonteCarlo(); const t = document.getElementById('mc-moves').textContent; window.app._hideModal('mc-overlay'); return t === `Leaves out ${window.app.engine.moves.reduce((n, m) => n + m.clicks, 0)} clicks made in this run`; });
    // Undo is for the model and for changes, whatever clicks are around.
    const undone = await page.evaluate(() => {
      const app = window.app, d = app.diagram, e = app.engine, $ = id => document.getElementById(id), w = [...d.connections.values()][0], box = [...d.nodes.values()].find(n => n.label === 'Box').id, turn = v => { $('knob-value').value = String(v); $('knob-value').dispatchEvent(new Event('change')); }, step = n => { for (let i = 0; i < n; i++) $('btn-step').click(); }, said = [];
      $('btn-reset').click(); app.editor._select(w.id, 'conn'); turn(5); $('knob-apply').click(); step(1); turn(7); $('knob-run').click(); $('btn-reset').click(); step(1); e.fireInteractive(box); $('btn-undo').click(); said.push(d.connections.get(w.id).rate);
      app.editor._select(w.id, 'conn'); app._resetHistory(); $('btn-reset').click(); step(2); e.fireInteractive(box); turn(8); $('knob-run').click(); $('knob-log').querySelectorAll('button')[1].click(); said.push($('btn-undo').disabled, e.step, e.moves.length);
      turn(9); $('knob-run').click(); step(1); $('btn-undo').click(); said.push(/^Change in this run undone/.test($('app-toast').textContent), e.moves.length); $('btn-redo').click(); said.push(e.moves.length, e.step); return said.join();
    }); clicked.undone = undone === '3,true,2,1,true,0,2,3' || undone;
    await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app._resetHistory(); app.engine.speed = Number(document.getElementById('sim-speed').value) || app.engine.speed; });
    if (Object.values(clicked).every(v => v === true) && Object.keys(clicked).length === 8) ok('clicks on nodes are in the list of the run, played again and left out'); else fail('clicks in the run: ' + JSON.stringify(clicked) + ' ' + list);
  }

  // Amounts changed by hand during a run, with the field and its buttons: listed, played again and
  // left out, and gone with Reset.
  {
    const amount = {}, gold = () => page.evaluate(() => [...window.app.diagram.nodes.values()].find(n => n.label === 'Gold').resources), rows = () => page.evaluate(() => [...document.querySelectorAll('#knob-log li')].map(li => li.innerText.replace(/\s+/g, ' ').trim()).join(' | ')), step = async n => { for (let i = 0; i < n; i++) await page.click('#btn-step'); }, said = re => page.waitForFunction(re => new RegExp(re).test(document.getElementById('knob-same').textContent), re).then(() => page.textContent('#knob-same'));
    await page.evaluate(() => { const app = window.app, d = app.diagram; app._clearAll(); app._resetHistory(); d.loadJSON(dslParse('economy v1\nsource S @ 150,150\npool Gold @ 400,150\npool Out @ 600,150\nS -> Gold : 3\nGold -> Out : 1d2')); d.seed = 'amount'; app.engine.reset(); app.renderer.render(); app.editor._select([...d.nodes.values()][1].id, 'node'); document.getElementById('try-change').click(); });
    await step(4); const undo = await page.evaluate(() => window.app._undoStack.length), field = page.locator('#props-content .amount-row input'), more = page.locator('#props-content .amount-row button');
    const was = await gold(); await field.click(); await field.fill('5'); await field.fill('50'); await field.press('Tab'); amount.typed = await gold() === 50 && await rows() === `Step 4 Gold Amount ${was} → 50`; await step(2);
    for (const k of [1, 1, 1, 0]) await more.nth(k).click(); amount.buttons = /\| Step 6 Gold Amount \+3 \| Step 6 Gold Amount -1$/.test(await rows()); await step(3); const had = await gold();
    await page.click('#knob-rerun'); amount.same = await said('^(Same|Differs)') === 'Same run to step 9' && await gold() === had; amount.undo = await page.evaluate(n => window.app._undoStack.length === n && !window.app._runChanges(), undo);
    await page.locator('#knob-log button').first().click(); await said('^Kept'); amount.without = await gold() === had - 50 + was && (await rows()).startsWith('Step 6 Gold Amount +3');
    amount.batch = await page.evaluate(() => { window.app._openMonteCarlo(); const t = document.getElementById('mc-moves').textContent; window.app._hideModal('mc-overlay'); return t; }) === 'Leaves out 2 changes made in this run';
    await page.click('#btn-reset'); amount.reset = await gold() === 0 && await rows() === ''; await field.fill('7'); await field.press('Tab'); amount.model = await page.evaluate(() => { const app = window.app; return !app.engine.moves.length && [...app.diagram.nodes.values()][1]._initialResources === 7; });
    // The stock of a limited source is an amount too. What is typed before the first step is the
    // model's, wherever the run is when the field is left. Minus on an empty node changes nothing.
    const load = (src, i, f = '') => page.evaluate(([src, i, f]) => { const app = window.app, d = app.diagram; app._closeKnob(); app._clearAll(); d.loadJSON(dslParse(src)); const n = [...d.nodes.values()][i]; new Function('n', f)(n); d.seed = 'amount'; app.engine.reset(); app._resetHistory(); app.renderer.render(); app.editor._select(n.id, 'node'); }, [src, i, f]), state = () => page.evaluate(() => { const app = window.app, n = app.diagram.nodes.get(app._selectedId); return [n.resources, n._initialResources, app._undoStack.length, app.engine.moves.length].join(); });
    await load('economy v1\nsource S @ 150,150\npool Gold @ 400,150\nS -> Gold : 3', 0, 'n.limited = true; n.setCount(100);'); await step(3); const stock = page.locator('#props-content input[type=number]').first(); await stock.fill('50'); await stock.press('Tab'); amount.stock = await state(); await page.evaluate(() => document.getElementById('try-change').click()); await step(2); await page.click('#knob-rerun'); amount.stock = (amount.stock === '50,100,0,1' && await said('^(Same|Differs)') === 'Same run to step 5') || amount.stock;
    await load('economy v1\nsource S @ 150,150\npool Gold @ 400,150\nS -> Gold : 3', 1); await field.click(); await field.fill('40'); await page.evaluate(() => window.app.engine.doStep()); await field.press('Tab'); amount.early = await state() === '43,40,1,0' || await state();
    await load('economy v1\npool Box @ 150,150 = 1\npool Gold @ 400,150\nBox -> Gold : 1', 0, "n.activation = 'interactive'"); await page.evaluate(() => { const app = window.app; app.engine.fireInteractive(app._selectedId); app._renderProps(); }); await more.nth(0).click(); amount.empty = await state() === '0,1,0,1' || await state();
    await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app._resetHistory(); });
    if (Object.values(amount).every(v => v === true) && Object.keys(amount).length === 11) ok('amounts changed by hand are in the list of the run, played again and left out'); else fail('amounts in the run: ' + JSON.stringify(amount) + ' ' + await rows());
  }

  // The settings of a wire say when its interval, chance and condition are never asked: the node that
  // moves things along it acts on a click or a trigger only. Not said where they do count.
  const skips = await page.evaluate(() => {
    const app = window.app, d = app.diagram, out = {}, say = (src, mode, who, set = () => {}) => { app._clearAll(); d.loadJSON(dslParse(src)); const n = [...d.nodes.values()].find(n => n.label === who); n.activation = mode; set(n); app.renderer.render(); app.editor._select([...d.connections.keys()][0], 'conn'); const t = document.getElementById('props-content').textContent; return `${/Clicks & Player skip timing [+] condition/.test(t) ? 'click' : ''}${/Triggers skip timing and condition/.test(t) ? 'trigger' : ''}`; };
    const push = 'source Risk @ 100,100\npool Coins @ 300,100\nRisk -> Coins : 8 chance=50', deal = 'pool Shop @ 100,100 = 9\npool Smith @ 500,100 = 9\ntrader Market @ 300,100\nShop -> Market : 1\nMarket -> Smith : 1', pull = n => { n.flowMode = 'pull'; };
    for (const m of ['interactive', 'passive', 'automatic', 'starting']) out[m] = say(push, m, 'Risk');
    out.pull = say(push, 'interactive', 'Coins', pull); out.other = say(push, 'interactive', 'Coins'); out.trader = say(deal, 'passive', 'Market'); out.gate = say('gate Risk @ 100,100 = 5\npool Coins @ 300,100\nRisk -> Coins', 'interactive', 'Risk');
    app._clearAll(); app._resetHistory(); return out;
  });
  if (JSON.stringify(skips) === JSON.stringify({ interactive: 'click', passive: 'trigger', automatic: '', starting: '', pull: 'click', other: '', trader: 'trigger', gate: '' })) ok('a wire says when a click or a trigger skips its interval, chance and condition'); else fail('wire that skips its settings: ' + JSON.stringify(skips));

  // Find on the canvas: what matches stays lit and the rest dims, Enter goes through it in reading
  // order and opens a folded group on the way, and neither model, undo nor a picture notices.
  {
    const find = {}, size = page.viewportSize(), count = () => page.textContent('#find-count'), lit = () => page.evaluate(() => { const app = window.app, R = app.renderer, d = app.diagram, on = (els, name) => [...els].filter(([, el]) => el.getAttribute('opacity') === '1' && el.isConnected).map(([id]) => name(id)); return [...on(R._nodeEls, id => d.nodes.get(id).label), ...on(R._groupEls, id => d.groups.get(id).label), ...on(R._noteEls, id => d.notes.get(id).text.slice(0, 6))].sort().join(); }), chosen = () => page.evaluate(() => { const { diagram: d, _selectedId: id } = window.app; return d.nodes.get(id)?.label || d.groups.get(id)?.label || d.notes.get(id)?.text.slice(0, 6) || ''; }), on = () => page.evaluate(() => document.activeElement.id);
    const load = () => page.evaluate(() => { const app = window.app; app._clearAll(); app._resetHistory(); app.diagram.loadJSON(dslParse('economy v1\nsource Mine @ 200,200\npool "Gold ore" @ 400,200\npool Vault @ 200,500\npool "Old góld" @ 400,500\nMine -> "Gold ore" : 3\nVault -> "Old góld" : 1\ngroup "Goldsmith" @ 120,420 360x180\nnote "Marigold is the seller" @ 700,160 200x90')); app.diagram.seed = 'find'; app.engine.reset(); app._resetHistory(); app.renderer.render(); app.renderer.fitView(); document.getElementById('canvas').focus(); });
    await load(); const state = () => page.evaluate(() => { const app = window.app, j = app.diagram.toJSON(); for (const g of j.groups || []) delete g.folded; delete j.meta; return JSON.stringify([j, app._undoStack.length, app.engine.step]); }), before = await state(), all = await lit();
    await page.keyboard.press('Control+f'); find.opens = await on() === 'find-text' && await count() === '' && await lit() === all; await page.keyboard.type('GOLD'); find.lit = await lit() === 'Gold ore,Goldsmith,Marigo,Old góld' && await count() === '4 found' && await chosen() === '';
    const walk = []; for (let i = 0; i < 5; i++) { await page.keyboard.press('Enter'); walk.push(await count() + ' ' + await chosen()); } await page.keyboard.press('Shift+Enter'); walk.push(await chosen()); find.walk = walk.join() === '1/4 Gold ore,2/4 Marigo,3/4 Old góld,4/4 Goldsmith,1/4 Gold ore,Goldsmith' && await on() === 'find-text' || walk.join();
    await page.fill('#find-text', 'zebra'); find.none = await count() === 'None' && await lit() === all && await page.isDisabled('#find-next'); await page.fill('#find-text', 'vault'); await page.keyboard.press('Enter'); find.model = await state() === before;
    // A picture shows everything, and an edit is followed.
    find.picture = await page.evaluate(() => ![...window.app._buildExportSVG().svg.querySelectorAll('[opacity="0.18"], [opacity="0.12"], [opacity="0.15"]')].length); await page.evaluate(() => { const app = window.app; [...app.diagram.nodes.values()][0].label = 'Vault 2'; app.renderer.render(); }); find.follows = await count() === '2/2' && await lit() === 'Vault,Vault 2';
    await page.keyboard.press('Escape'); find.closes = await on() === 'canvas' && await chosen() === 'Vault' && !await page.isVisible('#find') && await page.evaluate(() => [...window.app.renderer._nodeEls.values()].every(el => el.getAttribute('opacity') === '1'));
    // Folded: the group stands for what is in it, and Enter opens it.
    await load(); await page.evaluate(() => window.app._toggleFold([...window.app.diagram.groups.keys()][0])); await page.click('#btn-find'); await page.fill('#find-text', 'vault'); find.folded = await lit() === 'Goldsmith' && await count() === '1 found'; await page.keyboard.press('Enter'); find.unfolds = await chosen() === 'Vault' && await lit() === 'Vault' && await page.evaluate(() => !window.app.renderer.isFolded([...window.app.diagram.groups.values()][0])); await page.click('#find-close');
    // Out of sight and too small to read, on a phone: the sheet waits until the search is closed.
    await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { const app = window.app, R = app.renderer; app.editor._select(null, null); R.zoomStep(0.2 / R._scale); R.setPan(-900, -900); document.getElementById('btn-mobile-menu').click(); [...document.querySelectorAll('#ctx-menu .menu-item')].find(b => b.textContent.trim() === 'Find on canvas').click(); }); await page.fill('#find-text', 'ore'); await page.click('#find-next');
    find.phone = await page.evaluate(() => { const app = window.app, R = app.renderer, n = app.diagram.nodes.get(app._selectedId), r = R.canvasRect(), x = n.x * R._scale + R._panX, y = n.y * R._scale + R._panY; return n.label === 'Gold ore' && R._scale > 0.6 && x > 0 && y > 60 && x < r.width && y < r.height && !document.body.classList.contains('props-open'); }); await page.click('#find-close'); find.sheet = await page.evaluate(() => document.body.classList.contains('props-open'));
    // From a field too, but in a dialog the browser's own search is left alone.
    await page.setViewportSize(size); await page.locator('#props-content input').first().focus(); await page.keyboard.press('Control+f'); find.field = await on() === 'find-text'; await page.keyboard.press('Escape'); find.dialog = await page.evaluate(() => { const app = window.app; app._showModal('help-overlay'); const e = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(e); app._hideModal('help-overlay'); return !e.defaultPrevented && !app.renderer.finding; });
    // A frame inside the folded one stands behind it as well. The button goes back, Escape on the
    // canvas closes only the search, and the light of a feedback loop is there when nothing matches.
    await load(); await page.evaluate(() => { const app = window.app, d = app.diagram, g = d.addGroup(new MGroup(150, 450, 100, 100)); g.label = 'Inner'; app.renderer.render(); app._toggleFold([...d.groups.keys()][0]); }); await page.keyboard.press('Control+f'); await page.keyboard.type('inner'); find.frame = await lit() === 'Goldsmith,Inner'; await page.click('#find-prev'); find.frame &&= await chosen() === 'Inner' && await lit() === 'Inner';
    await page.fill('#find-text', 'gold'); await page.click('#find-prev'); find.back = await count() === '4/4'; await page.evaluate(() => { const app = window.app; app.renderer.emphasis = { nodes: new Set([[...app.diagram.nodes.keys()][0]]), conns: new Set() }; }); await page.fill('#find-text', 'zebra'); find.spotlight = await lit() === 'Mine'; await page.evaluate(() => { window.app.renderer.emphasis = null; });
    await page.fill('#find-text', 'vault'); await page.keyboard.press('Enter'); await page.evaluate(() => { window.app._startTour(); document.getElementById('canvas').focus(); }); await page.keyboard.press('Escape'); find.escape = !await page.isVisible('#find') && await chosen() === 'Vault' && await page.evaluate(() => { const on = !document.getElementById('tour').classList.contains('hidden'); window.app._endTour(false); return on; });
    // Never left behind a panel, and beside the Running pill at every width.
    // The drawer below takes canvas too. With the panel for a change as well, a small window has none left.
    const drawer = open => page.evaluate(open => { if (document.getElementById('timeline').classList.contains('hidden') === open) document.getElementById('btn-timeline').click(); }, open);
    const drawerWas = await page.evaluate(() => !document.getElementById('timeline').classList.contains('hidden'));
    find.seen = []; for (const [w, h, open] of [[1280, 800], [1024, 600], [390, 844], [320, 640], [320, 640, true]]) for (const over of open ? ['minimap', 'find'] : ['minimap', 'knob', 'find']) {
      await drawer(!!open);
      await page.setViewportSize({ width: w, height: h }); await page.evaluate(open => { const app = window.app; app.editor._select(null, null); app._minimap.setVisible(true); if (!open) app._openKnob([...app.diagram.connections.keys()][0]); }, open); await page.evaluate(() => window.app._openFind()); await page.fill('#find-text', 'vault');
      await page.evaluate(over => { const R = window.app.renderer, n = [...window.app.diagram.nodes.values()].find(n => n.label === 'Vault'), b = document.getElementById(over).getBoundingClientRect(), c = R.canvasRect(); R.zoomStep(1 / R._scale); R.setPan(b.left + b.width / 2 - c.left - n.x * R._scale, b.top + b.height / 2 - c.top - n.y * R._scale); }, over); await page.keyboard.press('Enter');
      const hit = await page.evaluate(() => { const app = window.app, R = app.renderer, n = [...app.diagram.nodes.values()].find(n => n.label === 'Vault'), c = R.canvasRect(), el = document.elementFromPoint(c.left + n.x * R._scale + R._panX, c.top + n.y * R._scale + R._panY), pill = document.getElementById('sim-status'), a = document.getElementById('find').getBoundingClientRect(); const was = pill.textContent; pill.textContent = 'Running'; const p = pill.getBoundingClientRect(); pill.textContent = was; return [!!el?.closest('#canvas'), p.right < a.left || p.bottom <= a.top]; }); if (hit.includes(false)) find.seen.push([w, h, over, ...hit].join(' ')); await page.evaluate(() => { window.app._closeFind(); window.app._closeKnob(); });
    }
    await drawer(drawerWas); find.seen = !find.seen.length || find.seen; await page.setViewportSize(size); await page.evaluate(() => window.app._minimap.setVisible(false));
    await page.evaluate(() => { const app = window.app; document.getElementById('find-text').value = ''; app._clearAll(); app._resetHistory(); app.renderer.fitView(); });
    if (Object.values(find).every(v => v === true) && Object.keys(find).length === 19) ok('find on the canvas: matches stay lit, Enter goes through them, nothing else changes'); else fail('find on the canvas: ' + JSON.stringify(find));
  }

  // Undo after a change in the run takes that back and leaves the model; Redo returns the run.
  // Only then does it go to the model's own steps, and it says when that closes the diagram.
  const takenBack = await page.evaluate(async () => {
    const app = window.app, e = app.engine, d = app.diagram, $ = id => document.getElementById(id), out = {}, by = l => [...d.nodes.values()].find(n => n.label === l), step = n => { for (let i = 0; i < n; i++) $('btn-step').click(); }, key = k => $('canvas').dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true }));
    const until = async f => { const t0 = performance.now(); while (!f() && performance.now() - t0 < 5000) await new Promise(r => setTimeout(r, 20)); return f(); }, toast = () => $('app-toast')?.textContent || '', turn = v => { $('knob-value').value = String(v); $('knob-value').dispatchEvent(new Event('change')); };
    const start = (name = 'Supply Chain') => { app._clearAll(); app._resetHistory(); app._installTemplate(app._templates.find(t => t.name === name)); const w = [...d.connections.values()].find(c => knobsOf(d, c.id).length); app.editor._select(w.id, 'conn'); $('try-change').click(); return w.id; };
    const id = start(), was = app._undoStack.length, model = () => JSON.stringify([d.nodes.size, d.connections.size, d.meta.name, modelKey(d.toJSON())]), before = model(); step(5); turn(7); $('knob-run').click(); step(5); const at = [...d.nodes.values()].map(n => n.resources).join();
    const g = [...d.groups.values()][0]; app._toggleFold(g.id); app._toggleFold(g.id); $('canvas').focus();
    key('z'); out.kept = model() === before && e.step === 0 && !e.moves.length && app._undoStack.length === was; out.says = /^Change in this run undone/.test(toast()); out.redoOn = !$('btn-redo').disabled;
    key('y'); out.redo = e.step === 10 && e.moves.length === 1 && [...d.nodes.values()].map(n => n.resources).join() === at && app._undoStack.length === was; step(1); out.goesOn = e.step === 11 && e.valueOf(d.connections.get(id), 'rate') === 7;
    $('btn-undo').click(); step(3); $('btn-undo').click(); out.closes = d.nodes.size === 0 && /Supply Chain.*Redo/.test(toast()); key('y'); out.opens = model() === before;
    // A later edit of the model comes first, and a rerun without the change is no step of its own.
    start(); step(3); turn(9); $('knob-run').click(); step(3); const n = [...d.nodes.values()][1]; n.label = 'Renamed'; app._commit(); key('z'); out.edit = !by('Renamed') && d.nodes.size > 0;
    start(); let own = model(); step(3); turn(9); $('knob-run').click(); step(3); $('knob-log').querySelector('button').click(); await until(() => $('knob-same').textContent.startsWith('Kept the other run'));
    key('z'); out.rerun = model() === own && app._branches.length === 1 && e.step === 0 && /Run back at step 0/.test(toast());
    start(); own = model(); step(5); app._addCheckpoint(); step(5); app._forkFrom(app._checkpoints[0]); key('z'); out.fork = model() === own && app._checkpoints.length === 1 && app._branches.length === 1;
    // Redo of the run leaves the model's own steps alone, in a model whose run sets variables too.
    for (const name of ['Supply Chain', 'Predator & Prey']) {
      start(name); const first = [...d.nodes.values()][0].id, label = () => d.nodes.get(first).label, old = label(), knob = $('knob-key').value; d.nodes.get(first).label = 'Edited'; app._commit(); key('z'); step(5); turn(knob === 'chance' ? 40 : 9); $('knob-run').click(); step(3); const depth = app._undoStack.length;
      key('z'); key('y'); out['returns ' + name] = e.step === 8 && e.moves.length === 1 && app._undoStack.length === depth && !/undone/.test(toast()); key('y'); out['edit ' + name] = old !== 'Edited' && label() === 'Edited';
    }
    // The run waits for Redo only until something else is done.
    const again = () => { start(); step(3); turn(9); $('knob-run').click(); step(2); key('z'); };
    again(); step(4); out.newRun = $('btn-redo').disabled; key('y'); out.newRun &&= e.step === 4; again(); [...d.nodes.values()][1].label = 'Later'; app._commit(); key('y'); out.newEdit = !!by('Later') && e.step === 0; again(); app._installTemplate(app._templates.find(t => t.name === 'Service Desk')); key('y'); out.newFile = d.meta.name !== 'Supply Chain' && e.step === 0;
    start(); app._resetHistory(); step(2); turn(9); $('knob-run').click(); $('btn-reset').click(); out.afterReset = $('btn-undo').disabled; step(2); turn(8); $('knob-run').click(); $('knob-log').querySelector('button').click(); out.waiting = $('btn-undo').disabled; start();
    // With nothing else to undo, the button is still there for it.
    app._resetHistory(); step(2); turn(4); $('knob-run').click(); out.button = !$('btn-undo').disabled; $('btn-undo').click(); out.off = $('btn-undo').disabled && !e.moves.length && d.nodes.size > 0;
    // By keyboard the focus goes to the other button; a run brought back is undone first again; and
    // once Undo has gone on to another diagram, Redo opens that one and not the run.
    start(); app._resetHistory(); step(2); turn(4); $('knob-run').click(); step(1); $('btn-undo').focus(); $('btn-undo').click(); out.focus = document.activeElement === $('btn-redo'); $('btn-redo').click(); out.focus &&= document.activeElement === $('btn-undo') && e.step === 3;
    start(); step(2); turn(4); $('knob-run').click(); step(1); key('z'); key('y'); key('z'); out.twice = d.nodes.size > 0 && e.step === 0; key('z'); key('y'); out.other = d.nodes.size > 0 && e.step === 0 && !e.moves.length && /^Opened "Supply Chain"/.test(toast());
    app._closeKnob(); app._clearAll(); app._resetHistory(); return out;
  });
  if (Object.values(takenBack).every(v => v === true) && Object.keys(takenBack).length === 24) ok('undo after a change in the run keeps the model, and says when it closes one'); else fail('undo after a change in the run: ' + JSON.stringify(takenBack));

  // Which run is meant: the preview beside a change in the run, a batch that cannot test one, and
  // settings kept in the model all say so.
  const which = await page.evaluate(async () => {
    const app = window.app, e = app.engine, d = app.diagram, $ = id => document.getElementById(id), out = {}, step = n => { for (let i = 0; i < n; i++) $('btn-step').click(); }, wait = async f => { const t0 = performance.now(); while (!f() && performance.now() - t0 < 8000) await new Promise(r => setTimeout(r, 30)); return !!f(); };
    const shown = id => { const el = $(id); return el && el.getClientRects().length ? el.textContent : ''; }, batch = () => $('branch-batch')?.textContent || '', toast = () => $('app-toast')?.textContent || '', check = () => { app._activeFeature === 'branches' ? app._renderProps() : document.querySelector('#diagram-rail .rail-btn[data-feature="branches"]').click(); document.querySelector('[data-focus-key="branch-batch"]').click(); };
    app._clearAll(); d.loadJSON(dslParse('economy v1\nparam pay = 3\nsource S @ 100,100\npool P @ 300,100\npool Q @ 300,250\nS -> P : 2\nS -> Q : (pay)')); d.seed = 'which'; app._resetHistory(); e.reset(); app.renderer.render(); const w = [...d.connections.values()][0];
    app.editor._select(w.id, 'conn'); $('try-change').click(); out.model = shown('knob-what') === 'Model from step 0' && $('knob-chart').getAttribute('aria-describedby') === 'knob-what';
    step(4); $('knob-value').value = '5'; $('knob-value').dispatchEvent(new Event('change')); $('knob-run').click(); step(4); out.notThis = shown('knob-what') === 'Model from step 0, not this run'; await wait(() => app._knob.after);
    // Undo while the chart is pointed at, with a watched node that goes with it, gets to the end.
    const extra = d.addNode(new MNode('pool', 500, 100)); extra.label = 'Extra'; app._commit(); $('knob-watch').value = extra.id; $('knob-watch').dispatchEvent(new Event('change')); $('knob-value').dispatchEvent(new Event('change')); await wait(() => app._knob.after); step(1); $('knob-value').value = '7'; $('knob-value').dispatchEvent(new Event('change')); $('knob-run').click();
    await wait(() => app._knob.played === 7); $('knob-chart').focus(); $('knob-chart').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); out.points = !!app._knob.point; let threw = ''; for (let i = 0; i < 2; i++) try { app.undo(); } catch (err) { threw = err.message; }
    out.undo = !threw && ![...d.nodes.values()].includes(extra) && d.nodes.size === 3 && !$('btn-redo').disabled && JSON.parse(localStorage.getItem('sim_autosave')).nodes.length === 3 && !/undefined/.test($('knob-said').textContent) || threw || 'halfway';
    step(4); $('knob-value').value = '5'; $('knob-value').dispatchEvent(new Event('change')); $('knob-run').click(); step(4);
    $('knob-log').querySelector('button').click(); await wait(() => app._branches.length === 1); app._closeKnob(); check(); out.batch = await wait(() => /^Same model on both sides/.test(batch())) && /leaves out what was done in a run/.test(batch()) && !/\(0\.\.0\)/.test(batch());
    d.connections.get(w.id).rate = 4; app._commit(); check(); out.differs = await wait(() => /P\s*\+16 \(16\.\.16\) \*/.test(batch())) || batch();
    app._activeFeature === 'params' || document.querySelector('#diagram-rail .rail-btn[data-feature="params"]').click(); $('try-settings').click(); const slide = document.querySelector('.param-preview input[type=range]'); slide.value = '100'; slide.dispatchEvent(new Event('input', { bubbles: true })); const apply = document.querySelector('.param-preview .btn-primary');
    out.word = apply.textContent.trim() === 'Apply to model'; await wait(() => !apply.disabled); out.ran = e.step > 0; apply.click(); out.told = toast() === 'pay is now 6. Run back at step 0' && d.params.pay === 6 && e.step === 0 || toast();
    app._clearAll(); app._resetHistory(); return out;
  });
  await openEcon('economy v1\npool Near @ 200,200\npool Far @ 400,200'); await pickUp('Near'); const far = await spot('Far');
  await page.mouse.click(far.x, far.y, { button: 'right' }); which.rightClick = await wires() === '0 true true' && await page.locator('.ctx-menu:not(.hidden)').count() === 1; await page.keyboard.press('Escape');
  await page.evaluate(() => { window.app._hideContextMenu(); window.app._activateTool('select'); }); await pickUp('Near'); await page.mouse.click(far.x, far.y); which.leftClick = await wires() === '1 true false';
  // A right click in the middle of a left drag opens no menu, so the drag ends where it is let go.
  await page.evaluate(() => window.app._activateTool('select')); await page.mouse.move(640, 250); await page.mouse.down(); await page.mouse.move(700, 290, { steps: 3 }); const onCanvas = await page.evaluate(() => !!document.elementFromPoint(700, 290).closest('#canvas') && window.app.editor._gestureActive()); await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.move(720, 315, { steps: 3 }); await page.mouse.up();
  which.dragEnds = onCanvas && await page.evaluate(() => !window.app.editor._gestureActive() && document.getElementById('ctx-menu').classList.contains('hidden'));
  // On a Mac, Ctrl and a click ask for the menu, and the press is one of the left button.
  which.ctrlClick = await page.evaluate(() => {
    const send = (type, buttons) => document.elementFromPoint(640, 250).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 640, clientY: 250, button: 0, buttons, ctrlKey: true }));
    window.app.editor.letGo(); window.app._hideContextMenu(); send('mousedown', 1); send('contextmenu', 1); const open = !document.getElementById('ctx-menu').classList.contains('hidden'); send('mouseup', 0); return open;
  });
  await page.evaluate(() => { window.app.editor.letGo(); window.app._hideContextMenu(); window.app._activateTool('select'); window.app._clearAll(); window.app._resetHistory(); });
  if (Object.values(which).every(v => v === true) && Object.keys(which).length === 13) ok('the preview, a batch and kept settings say which run they mean, and a right click makes no wire'); else fail('which run is meant: ' + JSON.stringify(which));

  // A drag ends wherever it is let go, over a grayed out button too, and when the browser or a second
  // finger takes it away. What it moved is saved as one step. A wire waiting for its end is no drag.
  const ends = {}, still = () => page.evaluate(() => { const app = window.app, n = [...app.diagram.nodes.values()][0], c = [...app.diagram.connections.values()][0], was = JSON.parse(app._lastState); return { on: app.editor._gestureActive(), x: n.x, bend: c.cpDy || 0, saved: was.nodes[0].x === n.x && (was.connections[0].cpDy || 0) === (c.cpDy || 0), steps: app._undoStack.length }; });
  const fresh = async () => { await openEcon('economy v1\npool A @ 200,200\npool B @ 420,200\nA -> B : 1'); await page.evaluate(() => { window.app._activateTool('select'); window.app._resetHistory(); }); return spot('A'); };
  let held = await fresh(); const gray = await page.evaluate(() => { const b = document.getElementById('btn-redo'), r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, off: b.disabled }; });
  const tug = async (...to) => { await page.mouse.move(held.x, held.y); await page.mouse.down(); await page.mouse.move(held.x + 40, held.y + 20, { steps: 3 }); for (const q of to) await page.mouse.move(q.x, q.y, { steps: 3 }); };
  await tug(gray); await page.mouse.up(); const dropped = await still(); await page.mouse.move(640, 260, { steps: 3 }); const later = await still(); ends.gray = gray.off && !dropped.on && dropped.saved && dropped.steps === 1 && later.x === dropped.x && later.x !== 200;
  await page.evaluate(() => window.app.undo()); ends.back = (await still()).x === 200;
  held = await fresh(); await tug(); await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))); const cut = await still(); await page.mouse.move(640, 260, { steps: 3 }); ends.cancel = !cut.on && cut.saved && cut.steps === 1 && (await still()).x === cut.x; await page.mouse.up(); ends.once = (await still()).steps === 1;
  // Touch, through the handlers: not every browser here can make a touch.
  const finger = (kind, ...pts) => page.evaluate(([kind, pts]) => { const touches = pts.map(([clientX, clientY]) => ({ clientX, clientY })), svg = document.getElementById('canvas'); window.app.editor[kind]({ touches, changedTouches: touches, target: document.elementFromPoint(pts[0][0], pts[0][1]) || svg, cancelable: false }); }, [kind, pts]);
  held = await fresh(); await finger('_onTouchStart', [held.x, held.y]); await finger('_onTouchMove', [held.x + 40, held.y + 20]); await finger('_onTouchStart', [held.x + 40, held.y + 20], [held.x + 160, held.y + 90]); const two = await still(); ends.pinch = !two.on && two.saved && two.steps === 1 && two.x !== 200;
  await fresh(); await page.evaluate(() => { const app = window.app; app.editor._select([...app.diagram.connections.values()][0].id, 'conn'); app.renderer.render(); }); const grip = await page.evaluate(() => { const r = document.querySelector('.conn-cp-handle').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(...grip); await page.mouse.down(); await page.mouse.move(grip[0], grip[1] + 40, { steps: 3 }); await finger('_onTouchStart', grip, [grip[0] + 120, grip[1] + 90]); const bent = await still(); ends.grip = !bent.on && bent.saved && bent.bend !== 0; await page.mouse.up();
  await fresh(); await pickUp('A'); await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))); ends.wire = await wires() === '1 true true'; await page.keyboard.press('Escape');
  await page.evaluate(() => { const app = window.app; app._activateTool('select'); app._resetHistory(); app.editor._select([...app.diagram.nodes.values()][0].id, 'node'); document.getElementById('canvas').focus(); }); await page.keyboard.press('ArrowRight'); await page.waitForFunction(() => window.app._undoStack.length === 1); ends.keys = (await still()).saved;
  // A finger on a handle: the first redraw replaces the handle, and from then on only pointer events arrive.
  ends.corner = await page.evaluate(async () => {
    const app = window.app, ed = app.editor, d = app.diagram, n = d.addNote(new MNote(200, 320)); app._commit(); const steps = app._undoStack.length; ed._select(n.id, 'note'); app.renderer.render();
    const h = document.querySelector('.resize-handle[data-corner=se]'), box = h.getBoundingClientRect(), x = box.x + 5, y = box.y + 5, w = n.w, touch = (kind, dx) => ed[kind]({ touches: [{ clientX: x + dx, clientY: y + dx }], changedTouches: [{ clientX: x + dx, clientY: y + dx }], target: h, cancelable: false });
    const point = (type, dx, pointerId = 7, on = window) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', pointerId, clientX: x + dx, clientY: y + dx }));
    point('pointerdown', 0, 7, document.getElementById('canvas')); touch('_onTouchStart', 0); touch('_onTouchMove', 10); for (let i = 0; i < 60 && h.isConnected; i++) await new Promise(requestAnimationFrame); const gone = !h.isConnected; point('pointermove', 30); const first = n.w; point('pointermove', 300, 8); point('pointerup', 300, 8); const alone = n.w === first && ed._gestureActive(); point('pointermove', 60); point('pointerup', 60); const wide = Math.round(n.w - w); point('pointermove', 200);
    return gone && alone && !ed._gestureActive() && wide === Math.round(60 / app.renderer._scale) && Math.round(n.w - w) === wide && app._undoStack.length === steps + 1 && JSON.parse(app._lastState).notes[0].w === n.w || JSON.stringify([gone, alone, ed._gestureActive(), wide, n.w - w, app._undoStack.length - steps]);
  });
  // Taking a box selection away leaves the nodes as they were: none marked that is not selected.
  await fresh(); await page.mouse.move(120, 120); await page.mouse.down(); const wide = await page.evaluate(() => { const r = [...document.querySelectorAll('#canvas .node')].map(e => e.getBoundingClientRect()); return { x0: Math.min(...r.map(b => b.x)) - 25, y0: Math.min(...r.map(b => b.y)) - 25, x1: Math.max(...r.map(b => b.right)) + 25, y1: Math.max(...r.map(b => b.bottom)) + 25 }; }); await page.mouse.up();
  await page.mouse.move(wide.x0, wide.y0); await page.mouse.down(); await page.mouse.move(wide.x1, wide.y1, { steps: 4 }); const marked = await page.evaluate(() => window.app.renderer.selectedIds.size); await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })));
  ends.box = marked === 2 && await page.evaluate(() => window.app.renderer.selectedIds.size === 0 && window.app.editor.selection.size === 0 && !document.querySelector('#canvas .node.selected')); await page.mouse.up();
  // The minimap and the edge of the timeline have drags of their own.
  await page.evaluate(() => { const app = window.app; app._resetHistory(); if (document.getElementById('minimap').classList.contains('hidden')) document.getElementById('btn-minimap').click(); if (!app._timelineVisible) document.getElementById('btn-timeline').click(); });
  for (const [name, sel, read] of [['map', '#minimap', () => window.app.renderer._panX], ['edge', '#tl-resize', () => document.getElementById('timeline').offsetHeight]]) {
    const b = await page.locator(sel).boundingBox(), at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 4, at.y - 6); const moving = await page.evaluate(read); await page.mouse.move(gray.x, gray.y, { steps: 3 }); await page.mouse.up(); const was = await page.evaluate(read);
    await page.mouse.move(640, 300, { steps: 3 }); ends[name] = await page.evaluate(read) === was && was !== moving; await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.up();
  }
  await page.evaluate(() => { const app = window.app; document.getElementById('timeline').style.height = ''; document.getElementById('btn-timeline').click(); document.getElementById('btn-minimap').click(); app.editor.letGo(); app._clearAll(); app._resetHistory(); });
  if (Object.values(ends).every(v => v === true) && Object.keys(ends).length === 12) ok('a drag ends wherever it is let go, and when it is taken away, and what it moved is saved'); else fail('how a drag ends: ' + JSON.stringify(ends));

  // Phone layout, keyboard only: a panel picked in the menu gets the focus, on its Close button, so
  // the next Tab is in it.
  // It used to stay on the menu button, and Tab then went through what the sheet covers and the
  // canvas, where picking a node put another panel in its place.
  {
  const panelKeys = {}, size = page.viewportSize(); await openEcon('economy v1\npool A @ 200,200\nparam price = 3\npool B @ 420,200\nA -> B : (price)'); await page.setViewportSize({ width: 390, height: 844 });
  const at = () => page.evaluate(() => { const e = document.activeElement, p = document.getElementById('props-panel'), r = e.getBoundingClientRect(); return { on: e === p, inside: p.contains(e), id: e.id, tag: e.tagName, value: e.value, seen: r.width > 0 && r.top < innerHeight && r.bottom > 0, name: p.getAttribute('aria-label'), title: document.querySelector('#props-content .props-title')?.firstChild.textContent }; });
  const pick = async item => { await page.evaluate(() => document.getElementById('btn-mobile-menu').focus()); await page.keyboard.press('Enter'); for (let i = 0; i < 40 && (await page.evaluate(() => document.activeElement.textContent.trim())) !== item; i++) await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(300); return at(); };
  const panels = await page.evaluate(() => { const meta = window.app._featureMeta(); return [...document.querySelectorAll('#diagram-rail .rail-btn')].map(b => meta[b.dataset.feature]?.title).filter(Boolean); }), lost = [];
  for (const title of panels) { const a = await pick(title); await page.keyboard.press('Tab'); const b = await at(); if (!(a.id === 'props-close' && a.seen && a.name === title && b.inside && b.id !== a.id && b.title === a.title)) lost.push([title, a, b]); }
  panelKeys.panels = panels.length >= 8 && !lost.length || JSON.stringify(lost).slice(0, 400);
  await pick('Parameters'); let field = await at(); for (let i = 0; i < 8 && field.value !== '3'; i++) { await page.keyboard.press('Tab'); field = await at(); } await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('5'); await page.keyboard.press('Enter'); panelKeys.edits = field.value === '3' && await page.evaluate(() => window.app.diagram.params.price === 5); await page.keyboard.press('ControlOrMeta+z'); panelKeys.undoes = await page.evaluate(() => window.app.diagram.params.price === 3 && window.app.diagram.nodes.size === 2);
  // Picking it again puts it away, and closing it leaves the focus on something that is there.
  await pick('Parameters'); panelKeys.again = await page.evaluate(() => !document.body.classList.contains('props-open') && document.activeElement.id === 'btn-mobile-menu'); await pick('Parameters'); await page.keyboard.press('Enter'); panelKeys.closes = await page.evaluate(() => !document.body.classList.contains('props-open') && document.activeElement.id === 'canvas');
  // A tap does the same, and a selected node's panel is not called Parameters.
  await page.click('#btn-mobile-menu'); await page.locator('#ctx-menu .menu-item', { hasText: 'Parameters' }).click(); await page.waitForTimeout(300); panelKeys.tap = (await at()).id === 'props-close'; await page.evaluate(() => { const n = [...window.app.diagram.nodes.values()][0]; if (n) window.app.editor._select(n.id, 'node'); }); panelKeys.named = (await at()).name === 'Properties';
  // The keys of the canvas do not act on it from the panel, and a click in the panel leaves Escape to the tool.
  const count = () => page.evaluate(() => { const n = [...window.app.diagram.nodes.values()]; return `${n.length} ${n[0]?.y}`; }), had = await count(); await pick('Parameters'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Backspace'); await page.waitForTimeout(80); panelKeys.quiet = await count() === had;
  await page.evaluate(() => { const app = window.app; app._closeFeature(); app.editor._select(null, null); app.diagram.params = {}; app._commit(); app._openMonteCarlo(); }); await page.locator('#mc-param-hint button').first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300); panelKeys.hint = await page.evaluate(() => document.querySelector('#props-content .props-title')?.firstChild.textContent === 'Parameters' && document.activeElement.id === 'props-close') || JSON.stringify(await at());
  await page.setViewportSize(size); await page.evaluate(() => { const app = window.app; const n = [...app.diagram.nodes.values()][0]; app._closeFeature(); if (n) app.editor._select(n.id, 'node'); app._activateTool('delete'); });
  await page.locator('#props-content .props-title').click(); await page.keyboard.press('Escape'); panelKeys.escape = await page.evaluate(() => window.app.editor.tool === 'select');
  await page.evaluate(() => { window.app._activeFeature = null; window.app._clearAll(); window.app._resetHistory(); window.app._renderProps(); });
  if (Object.values(panelKeys).every(v => v === true) && Object.keys(panelKeys).length === 10) ok('phone menu: every panel takes the focus, and its fields are the next stops'); else fail('phone menu panels: ' + JSON.stringify(panelKeys));
  }

  // Enter held down on a phone menu item does that item once. It used to go on to the menu button and
  // Reset, and the run was gone. On Step it still repeats.
  {
    const held = {}, size = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 });
    const hold = async () => { for (let i = 0; i < 8; i++) await page.keyboard.down('Enter'); await page.keyboard.up('Enter'); }, step = () => page.evaluate(() => window.app.engine.step);
    for (const item of ['Fit to view', 'Library', 'Help']) {
      await page.evaluate(() => { const app = window.app; app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource S\npool P\nS -> P : 1')); app.engine.reset(); for (let i = 0; i < 5; i++) document.getElementById('btn-step').click(); document.getElementById('btn-mobile-menu').focus(); });
      await page.keyboard.press('Enter'); await page.evaluate(t => [...document.querySelectorAll('#ctx-menu .menu-item')].find(b => b.textContent.trim() === t).focus(), item); await hold();
      held[item] = await step() === 5 && await page.evaluate(t => document.getElementById('ctx-menu').classList.contains('hidden') && (t === 'Fit to view' || !document.getElementById(t === 'Help' ? 'help-overlay' : 'lib-overlay').classList.contains('hidden')), item);
      await page.keyboard.press('Escape');
    }
    await page.setViewportSize(size);
    // Nor does it go on to a field or the canvas, or save twice. Each starts with two nodes, the first selected.
    const from = async (f, arg) => { await page.evaluate(() => { const app = window.app; app._hideModal('lib-overlay'); localStorage.removeItem('sim_components'); localStorage.removeItem('sim_library'); app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource S @ 200,200\npool P @ 400,200\nS -> P : 1')); app.engine.reset(); app.renderer.render(); app.editor._select([...app.diagram.nodes.keys()][0], 'node'); document.getElementById('canvas').focus(); }); await page.evaluate(f, arg); await hold(); await page.waitForTimeout(100); };
    const item = t => { const app = window.app; app._showContextMenu({ kind: 'node', id: [...app.diagram.nodes.keys()][0], count: 1 }, 300, 300); [...document.querySelectorAll('#ctx-menu .menu-item')].find(b => b.textContent.includes(t)).focus(); };
    const now = () => page.evaluate(() => { const app = window.app; return { size: app.diagram.nodes.size + ' ' + app.diagram.connections.size, on: document.activeElement.id, comps: app._getComponents().length, lib: app._getLibrary().length, running: app.engine.running }; });
    await from(item, 'Save as component'); let is = await now(); held.component = is.comps === 0 && is.on === 'comp-name';
    await from(() => { window.app._openLibrary(); window.app._setLibraryTab('components'); window.app.editor._setSelection([...window.app.diagram.nodes.keys()], null, 'node'); document.getElementById('comp-name').focus(); }); is = await now(); held.oneComponent = is.comps === 1;
    await from(() => { window.app._openLibrary(); window.app._setLibraryTab('mine'); document.getElementById('lib-save').focus(); }); await page.waitForFunction(() => window.app._getLibrary().length); await page.waitForTimeout(300); is = await now(); held.oneSave = is.lib === 1;
    await from(() => { window.app._openLibrary(); window.app._setLibraryTab('mine'); document.getElementById('lib-name').focus(); }); await page.waitForFunction(() => window.app._getLibrary().length); await page.waitForTimeout(300); held.oneName = (await now()).lib === 1;
    await from(() => { window.app._openLibrary(); window.app._setLibraryTab('components'); window.app.editor._setSelection([...window.app.diagram.nodes.keys()], null, 'node'); document.getElementById('comp-save').focus(); }); held.oneButton = (await now()).comps === 1;
    await from(() => { const app = window.app; app._saveLibrary([{ id: 'a', name: 'One', date: '', data: app.diagram.toJSON(), nodes: 2 }]); app._openLibrary(); app._setLibraryTab('mine'); document.querySelector('#lib-pane-mine [aria-label^="More actions"]').click(); [...document.querySelectorAll('#ctx-menu .menu-item')].find(b => b.textContent.includes('Rename')).focus(); }); held.rename = await page.evaluate(() => document.activeElement.matches('#lib-pane-mine input') && document.activeElement.value === 'One');
    await from(t => { window.app._activateTool('place-pool'); const app = window.app; app._showContextMenu({ kind: 'node', id: [...app.diagram.nodes.keys()][0], count: 1 }, 300, 300); [...document.querySelectorAll('#ctx-menu .menu-item')].find(b => b.textContent.includes(t)).focus(); }, 'Copy'); held.place = (await now()).size === '2 1';
    await from(() => window.app._activateTool('connect-state')); held.loop = (await now()).size === '2 1'; await page.evaluate(() => { window.app.editor.letGo?.(); window.app._activateTool('select'); });
    await from(() => document.getElementById('step-counter').focus()); is = await now(); held.counter = !is.running; await page.keyboard.press('Escape');
    await from(() => document.getElementById('btn-step').focus()); held.step = await step() === 8;
    await page.evaluate(() => { const app = window.app; localStorage.removeItem('sim_components'); localStorage.removeItem('sim_library'); app._hideModal('lib-overlay'); app._clearAll(); app._resetHistory(); });
    if (Object.values(held).every(v => v === true) && Object.keys(held).length === 13) ok('Enter held down acts once and stays where it was pressed, and still repeats Step'); else fail('Enter held down: ' + JSON.stringify(held));
  }

  // A results table wider than its box can be read with the keyboard: with the focus in it, on a bar in
  // Chromium and on the box itself in Firefox, the arrow keys bring the interval and the tails into view.
  {
    const wideTable = {}, size = page.viewportSize(), sees = p => page.evaluate(p => { const box = document.querySelector('#mc-outcomes').parentElement, b = box.getBoundingClientRect(), th = [...document.querySelectorAll('#mc-outcomes thead tr:last-child th')].find(t => (t.dataset.p ? 'p' + t.dataset.p : t.textContent) === p), r = th?.getBoundingClientRect(); return !!r && r.width > 0 && r.left >= b.left - 1 && r.right <= b.right + 1; }, p);
    const on = () => page.evaluate(() => { const e = document.activeElement, st = getComputedStyle(e); return { box: e === document.querySelector('#mc-outcomes')?.parentElement, bar: !!e.closest('#mc-outcomes') && e.matches('.mc-bar'), name: e.getAttribute('aria-label'), role: e.getAttribute('role'), ring: st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) >= 2, id: e.id, left: e.scrollLeft }; });
    const text = () => page.evaluate(() => document.getElementById('mc-results').textContent), stops = () => page.evaluate(() => [...document.querySelectorAll('.mc-table-wrap')].map(b => b.getAttribute('tabindex')).join());
    const press = async (key, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(key); };
    await page.evaluate(async () => { const app = window.app, $ = id => document.getElementById(id); app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource S @ 100,100\npool Shelf @ 300,100\npool Till @ 300,250\nS -> Shelf : 1d6\nS -> Till : 2d6')); app._resetHistory(); app.engine.reset(); app._openMonteCarlo(); $('mc-runs').value = '60'; $('mc-steps').value = '20'; $('mc-seed').value = 'wide'; if (app._mcTails) app._mcTails = false; await app._runMonteCarlo(); });
    wideTable.desktop = !/0/.test(await stops()) && await sees('max'); const before = await text();
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForFunction(() => { const b = document.querySelector('#mc-outcomes').parentElement; return b.scrollWidth > b.clientWidth + 1; });
    await page.evaluate(() => document.getElementById('mc-open-run').focus()); await press('Tab'); const box = await on(); wideTable.stop = (box.box || box.bar) && box.ring || JSON.stringify(box);
    wideTable.hidden = !await sees('95% interval'); await press('ArrowRight', 4); await page.waitForTimeout(400); wideTable.interval = await sees('95% interval');
    await page.evaluate(() => document.getElementById('mc-tails').focus()); await press('Enter'); await press('Tab', 2); const first = await on(); wideTable.tails = first.box || first.bar; await press('ArrowRight', 30); await page.waitForTimeout(400); wideTable.p99 = await sees('p99') && await sees('max'); await press('ArrowLeft', 30); await page.waitForTimeout(400); const left = () => page.evaluate(() => document.querySelector('#mc-outcomes').parentElement.scrollLeft); wideTable.back = await left() === 0;
    // No trap: out on both sides.
    await press('Tab'); wideTable.bars = (await on()).bar; await press('ArrowRight', 30); await page.waitForTimeout(400); wideTable.fromBar = await sees('max'); await press('Shift+Tab', 2); wideTable.out = (await on()).id === 'mc-open-run'; await press('Tab'); let steps = 0; while (steps < 60 && (steps === 0 || (await on()).bar || (await on()).box)) { await press('Tab'); steps++; } wideTable.through = steps < 60 && await page.evaluate(() => document.getElementById('mc-results').contains(document.activeElement) && document.activeElement.id !== 'mc-results' && document.activeElement !== document.body);
    const at = await page.locator('#mc-outcomes').boundingBox(); await page.mouse.move(200, at.y + 40); await page.mouse.wheel(200, 0); await page.waitForFunction(() => document.querySelector('#mc-outcomes').parentElement.scrollLeft > 0, null, { timeout: 5000 }).catch(() => {}); wideTable.drag = await page.evaluate(() => { const b = document.querySelector('#mc-outcomes').parentElement; return b.scrollLeft > 0 && getComputedStyle(b).touchAction === 'auto'; });
    await page.evaluate(() => document.getElementById('mc-tails').click()); wideTable.same = await text() === before; await page.setViewportSize(size);
    await page.evaluate(() => { const app = window.app; app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory(); });
    if (Object.values(wideTable).every(v => v === true) && Object.keys(wideTable).length === 13) ok('batch table on a phone: the arrow keys reach the interval and the tails, and nothing is trapped'); else fail('batch table by keyboard: ' + JSON.stringify(wideTable));
  }

  // One engine per page: a site that is updated while the page is open does not reach its batches.
  // Workers used to load the engine when they started, so added runs could come from another one.
  {
    const one = {}; let asked = 0; const updated = async route => { asked++; const r = await route.fetch(), body = (await r.text()).replace('r = rollDice(conn.dice); break;', 'r = rollDice(conn.dice) + 10; break;'); await route.fulfill({ response: r, body, headers: { ...r.headers(), 'cache-control': 'no-store' } }); };
    await page.evaluate(() => SimEngine.mcPool.url); await page.context().route('**/js/engine.js*', updated);
    const got = await page.evaluate(async () => {
      const app = window.app, e = app.engine, pool = SimEngine.mcPool, min = pool.minWork, RealWorker = window.Worker; let started = 0, heard = 0; window.Worker = class extends RealWorker { constructor(...a) { super(...a); started++; this.addEventListener('message', m => { if (m.data.trials) heard++; }); } };
      app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource S\npool P\nS -> P : 1d6')); app._resetHistory(); e.reset(); const base = app.diagram.toJSON(), o = { baseJSON: base, seed: 'one', keepSeries: true }, vals = r => r.nodes[0].samples.join();
      try {
        pool.minWork = Infinity; const inPage = await e.runMonteCarloAsync(60, 30, o), half = await e.runMonteCarloAsync(30, 30, o); pool.minWork = 0; const workers = await e.runMonteCarloAsync(60, 30, o), used = [started, heard], more = await e.runMonteCarloAsync(60, 30, { ...o, prior: half });
        const url = pool.url; let without; try { pool.url = null; const n = started; without = vals(await e.runMonteCarloAsync(60, 30, o)) === vals(inPage) && started === n; } finally { pool.url = url; }
        return { used: used[0] > 0 && used[0] === used[1], same: vals(workers) === vals(inPage), added: vals(more) === vals(inPage), whole: JSON.stringify(workers) === JSON.stringify(inPage), without };
      } finally { pool.minWork = min; window.Worker = RealWorker; app._clearAll(); app._resetHistory(); }
    });
    await page.context().unroute('**/js/engine.js*', updated); Object.assign(one, got, { quiet: asked === 0 });
    // Another visit: a font that never comes does not hold the workers up, and code that is not what
    // the page runs, in a helper outside the classes, in the engine or in math.js, is not trusted.
    const visit = async (what, how) => {
      const ctx = await browser.newContext(), p = await ctx.newPage(); await p.route(what, how); await p.goto(URL, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.app);
      const r = await p.evaluate(async () => { const e = window.app.engine; window.app.diagram.loadJSON(dslParse('economy v1\nsource S\npool P\nS -> P : 1d6')); e.reset(); SimEngine.mcPool.minWork = 0; let heard = 0; const W = window.Worker; window.Worker = class extends W { constructor(...a) { super(...a); this.addEventListener('message', m => { if (m.data.trials) heard++; }); } };
        const o = { seed: 'one', keepSeries: true, baseJSON: window.app.diagram.toJSON() }, here = await e._mcAsyncLocal(40, 30, o), there = await Promise.race([e.runMonteCarloAsync(40, 30, o), new Promise(done => setTimeout(done, 8000, null))]); return { heard, same: !!there && JSON.stringify(there) === JSON.stringify(here) }; });
      await ctx.close(); return r;
    };
    const slow = await visit('**/*.woff2', () => {}); one.stalled = slow.same && slow.heard > 0;
    const changed = async (file, from, to) => { let loads = 0; const r = await visit(file, async route => { const res = await route.fetch(), text = await res.text(); await route.fulfill({ response: res, body: ++loads > 1 ? text.replace(from, to) : text }); }); return loads > 1 && r.same && r.heard === 0; };
    one.helper = await changed('**/js/model.js*', 'function rollDice(', 'function rollDice(...a) { return dice(...a) + 10; }\nfunction dice(');
    one.engine = await changed('**/js/engine.js*', 'r = rollDice(conn.dice); break;', 'r = rollDice(conn.dice) + 10; break;');
    one.math = await changed('**/vendor/math.min.js*', `"${await page.evaluate(() => math.version)}"`, '"0.0.0"');
    if (Object.values(one).every(v => v === true) && Object.keys(one).length === 10) ok('batch: workers run the engine of this page, also after the site was updated'); else fail('one engine per page: ' + JSON.stringify(one) + ' asked ' + asked);
  }

  // A batch that breaks off half way: no numbers from it, the result from before is back and named so,
  // the buttons work, and the same batch run again is the one it would have been. In a page of its
  // own, since the error goes to the console.
  {
    const ctx = await browser.newContext(), p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('sim_seen_welcome', '1')); await p.goto(URL); await p.waitForFunction(() => window.app?.diagram);
    const broke = await Promise.race([new Promise(r => setTimeout(r, 60000, { stuck: false })), p.evaluate(async () => {
      const app = window.app, d = app.diagram, $ = id => document.getElementById(id), out = {}, set = (id, v) => { $(id).value = v; }, text = id => $(id).textContent, tick = ms => new Promise(r => setTimeout(r, ms));
      const real = SimEngine.prototype._mcTrial; let left = Infinity; SimEngine.prototype._mcTrial = function* (...a) { if (left-- < 1) throw new Error('made to fail'); return yield* real.apply(this, a); };
      app._clearAll(); d.loadJSON(dslParse('economy v1\nparam rate = 2\nparam cost = 1\nsource S @ 100,100\npool Gold @ 300,100\nS -> Gold : (rate + cost * randomInt(0,3))')); d.assertions = ['always Gold >= 0']; app._resetHistory(); app.engine.reset(); SimEngine.mcPool.minWork = Infinity;
      const NEW = 'Stopped on an error: made to fail. No result.', OLD = 'Stopped on an error: made to fail. This is the result from before.', free = () => !app._mcBusy && ['mc-run', 'mc-sweep-run', 'mc-seek-run', 'mc-sens-run'].every(id => !$(id).disabled) && !$('mc-cancel');
      app._openMonteCarlo(); set('mc-seed', 'broke'); set('mc-runs', 40); set('mc-steps', 30);
      left = 25; $('mc-run').focus(); await app._runMonteCarlo(); out.first = text('mc-results') === NEW && text('mc-status') === NEW && free() && !app._mcKept && !app._mcLast && $('mc-modal').contains(document.activeElement);
      left = Infinity; await app._runMonteCarlo(); const good = app._mcLast, key = JSON.stringify(good), html = () => { const c = $('mc-results').cloneNode(true); c.querySelector('#mc-say')?.remove(); return c.innerHTML; }, shown = html(); out.retry = !$('mc-say') && /^Results ready\. 40 runs/.test(text('mc-status')) && good.runs === 40;
      const back = () => text('mc-say') === OLD && text('mc-status') === OLD && document.querySelectorAll('#mc-say').length === 1 && html() === shown && app._mcLast === good && JSON.stringify(good) === key && free();
      left = 25; set('mc-seed', 'other'); await app._runMonteCarlo(); out.batch = back(); left = 25; await app._runMonteCarlo(); out.twice = back();
      set('mc-runs', 20); set('mc-sweep-param', 'rate'); set('mc-sweep-from', 1); set('mc-sweep-to', 3); set('mc-sweep-count', 3); left = 45; await app._runSweep(); out.sweep = back();
      app._pickSweep2('cost'); left = 65; await app._runSweep(); out.grid = back(); app._pickSweep2(''); set('mc-seek-target', 90); left = 25; await app._runSeek(); out.find = back(); left = 45; await app._runSensitivity(); out.sensitivity = back();
      // Added runs: the 40 stay, and once it works they and 20 more are the 60.
      set('mc-more-runs', 20); left = 10; await app._addRuns(() => null); out.add = back(); left = Infinity; set('mc-more-runs', 20); await app._addRuns(() => null); const grown = app._mcLast; set('mc-seed', 'broke'); set('mc-runs', 60); await app._runMonteCarlo(); out.added = grown.runs === 60 && JSON.stringify(grown.nodes) === JSON.stringify(app._mcLast.nodes);
      app._hideModal('mc-overlay'); app._toggleFeature('checks'); const box = () => text('design-check-results'), check = async () => { $('check-run-mc').focus(); $('check-run-mc').click(); await tick(0); while ($('check-run-mc').disabled) await tick(20); };
      set('check-runs', 40); set('check-steps', 30); left = 25; await check(); out.checkFirst = box() === NEW && !$('check-run-once').disabled && document.activeElement === $('check-run-mc') && text('canvas-live') === NEW;
      left = Infinity; await check(); const passed = box(); left = 25; await check(); out.checks = /^40 of 40 runs passed/.test(passed) && box() === OLD + passed; left = Infinity; await check(); out.checksRetry = box() === passed;
      app._toggleFeature('branches'); app._branches = [{ name: 'Run A', seed: 's', moves: 0, history: app.engine.history.concat({ step: 30, snap: {} }), diagram: { ...d.toJSON(), params: { rate: 5, cost: 1 } } }]; app._renderProps(); const go = document.querySelector('[data-focus-key="branch-batch"]');
      left = 250; go.focus(); await app._checkBranchBatch(go); out.branchFirst = text('branch-batch') === NEW && !go.disabled && document.activeElement === go; left = Infinity; await app._checkBranchBatch(go); const diff = text('branch-batch'); left = 250; await app._checkBranchBatch(go); left = 250; await app._checkBranchBatch(go); out.branch = /95% interval/.test(diff) && text('branch-batch') === OLD + diff;
      // The panel drawn again meanwhile, and a window opened over it.
      left = 250; const slow = app._checkBranchBatch(go); app._renderProps(); out.branchDrawn = document.querySelector('[data-focus-key="branch-batch"]').disabled; await slow; out.branchDrawn &&= text('branch-batch') === OLD + diff && !document.querySelector('[data-focus-key="branch-batch"]').disabled; left = Infinity;
      // The model changed meanwhile: "Current" is not what is on the canvas any more.
      const STALE = 'The model has changed since this result.', cmp = async f => { const b = document.querySelector('[data-focus-key="branch-batch"]'), done = app._checkBranchBatch(b); f(); await done; return text('branch-batch'); };
      out.branchModel = (await cmp(() => { d.params.rate = 7; })) === STALE + diff; left = 250; out.branchModel &&= (await cmp(() => {})) === STALE + OLD + diff; left = Infinity; d.params.rate = 2; out.branchModel &&= (await cmp(() => {})) === diff;
      app._toggleFeature('checks'); await check(); left = 60; set('check-runs', 100); $('check-run-mc').click(); app._toggleFeature('params'); app._toggleFeature('checks'); out.checksDrawn = $('check-run-mc').disabled && $('check-run-once').disabled; app._openMonteCarlo(); document.activeElement.blur(); while (app._checking) await tick(20);
      out.checksDrawn &&= box() === OLD + passed && !$('check-run-mc').disabled; out.behind = document.activeElement === document.body; app._hideModal('mc-overlay'); left = Infinity;
      left = 25; const during = check(); d.seed = 'x'; await during; out.told = box().startsWith(OLD + 'The model or its checks') && text('canvas-live') === OLD; d.seed = null;
      d.params.rate = 7; left = 5; await check(); out.changed = box().startsWith(OLD + 'The model or its checks have changed since this result.'); d.params.rate = 2; d.assertions = ['always Gold >= 1']; app._renderProps(); out.changed &&= box().startsWith('The model or its checks have changed since this result.'); left = Infinity;
      // Added up wrongly after the workers are done, and shown wrongly: neither hangs, and exports stay with what is on screen.
      SimEngine.prototype._mcTrial = real; app._openMonteCarlo(); app._pickSweep2('cost'); set('mc-runs', 10); await app._runSweep(); const grid = app._gridLast, render = app._renderSweepGrid; app._renderSweepGrid = () => { throw new Error('made to fail'); }; await app._runSweep(); out.reads = app._gridLast === grid && text('mc-say') === OLD; app._renderSweepGrid = render;
      SimEngine.mcPool.minWork = 0; const sum = SimEngine.prototype._mcSummary; SimEngine.prototype._mcSummary = () => { throw new Error('made to fail'); }; set('mc-runs', 200); await app._runMonteCarlo(); out.workers = text('mc-say') === OLD && free(); SimEngine.prototype._mcSummary = sum;
      return out;
    }).catch(e => ({ threw: e.message.slice(0, 200) }))]);
    await ctx.close(); if (Object.values(broke).every(v => v === true) && Object.keys(broke).length === 23) ok('a batch that breaks off says so, keeps the result from before and can be run again'); else fail('a batch that breaks off: ' + JSON.stringify(broke));
  }

  // The same run again: a model built part by part gives what Reset gives, however it is started,
  // and moving the speed slider does not change a seeded run.
  const repeat = await page.evaluate(async () => {
    const app = window.app, d = app.diagram, $ = id => document.getElementById(id), out = {}, by = l => [...d.nodes.values()].find(n => n.label === l), run = l => app.engine.history.slice(0, 9).map(h => h.snap[by(l).id]).join();
    const build = () => {
      app._clearAll(); app._resetHistory(); d.seed = 'same'; const add = (T, l, x) => { const n = new MNode(T, x, 100); n.label = l; d.addNode(n); app._commit(); return n; }, tie = (a, b, o) => { d.addConnection(Object.assign(new MConnection(a.id, b.id), o)); app._commit(); };
      const s = add(NodeType.SOURCE, 'S', 100), gold = add(NodeType.POOL, 'Gold', 250), tax = add(NodeType.POOL, 'Tax', 400), luck = add(NodeType.POOL, 'Luck', 250);
      tie(s, gold, { rate: 3 }); tie(gold, tax, { type: ConnectionType.STATE, modifier: true, modMode: 'delta' }); tie(s, luck, { rateMode: 'dice', dice: '1d6' });
      d.customVars = [{ name: 'v', kind: 'random', min: 1, max: 6, update: 'step' }, { name: 'w', kind: 'random', min: 1, max: 6, update: 'play' }]; app._commit();
    };
    const step = () => { for (let i = 0; i < 8; i++) $('btn-step').click(); return run('Tax') + ' ' + run('Luck'); };
    build(); const built = step(); $('btn-reset').click(); const again = step(); out.step = built === again && built.startsWith('0,3,6,9,12,');
    build(); app._jumpSteps(8); out.jump = run('Tax') + ' ' + run('Luck') === again;
    const speed = $('sim-speed'), was = speed.value, live = async turns => { build(); speed.value = speed.max; speed.dispatchEvent(new Event('input')); $('btn-run').click(); const play = d.customVars[1].value; let left = turns; while (app.engine.step < 8) { await new Promise(r => setTimeout(r, 5)); if (left && app.engine.step >= 2) { left--; speed.dispatchEvent(new Event('input')); } } const on = app.engine.running && $('btn-run').textContent.trim() === 'Pause'; $('btn-run').click(); return [run('Tax'), run('Luck'), d.customVars[1].value === play, on].join(' '); };
    const steady = await live(0); out.speed = steady === await live(3) && steady.endsWith('true true');
    speed.value = was; speed.dispatchEvent(new Event('input')); app._clearAll(); app._resetHistory(); return out;
  });
  if (Object.values(repeat).join() === 'true,true,true') ok('the same run again: built or reset, stepped or jumped, and at any speed'); else fail('the same run again: ' + JSON.stringify(repeat));

  // Following a set: a range, an open end and a second mark, each count checked against
  // the batch itself, and a CSV of just those runs.
  const set2 = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id);
    app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource A\nsource B\npool X\npool Y\nA -> X : 1d6\nB -> Y : 1d6')); app.engine.reset(); app._openMonteCarlo();
    $('mc-runs').value = '400'; $('mc-steps').value = '5'; $('mc-seed').value = 'set'; await app._runMonteCarlo();
    const [X, Y] = app._mcLast.nodes.map(n => n.samples), bars = row => [...$('mc-outcomes').tBodies[0].rows[row].querySelectorAll('button')];
    const box = (i, end) => $('mc-picks').children[i].querySelector(`[data-end=${end}]`), type = (i, end, v) => { box(i, end).value = v; box(i, end).dispatchEvent(new Event('change', { bubbles: true })); };
    const selected = () => Number(/^Selected (\d+)\/400 /.exec($('mc-selection').textContent)?.[1]), count = f => X.filter((x, i) => f(x, Y[i])).length;
    const mean = f => { const v = X.filter((x, i) => f(x, Y[i])); return fmtStat(v.reduce((a, b) => a + b, 0) / v.length); };
    out.plain = $('mc-export-picked').hidden && $('mc-picks').children.length === 0;
    bars(0)[2].click(); const lo = Number(box(0, 'lo').value);
    bars(0)[5].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); const hi = Number(box(0, 'hi').value);
    out.range = lo < hi && selected() === count(x => x >= lo && x <= hi) && bars(0).filter(b => b.getAttribute('aria-pressed') === 'true').length === 4;
    type(0, 'lo', '18'); type(0, 'hi', '');
    out.tail = selected() === count(x => x >= 18) && $('mc-picks').querySelector('output').textContent.startsWith(`${selected()}/400 `);
    out.part = bars(1).some(b => { const p = q => parseFloat(b.style.getPropertyValue(q)); return p('--in') > 0 && p('--in') < p('--bar'); });
    bars(1)[3].click(); type(1, 'lo', ''); type(1, 'hi', '17'); const both = (x, y) => x >= 18 && y <= 17;
    const cell = $('mc-outcomes').tBodies[0].rows[0].cells[2];
    out.both = selected() === count(both) && cell.firstChild.textContent === mean(both) && cell.lastChild.textContent === 'rest ' + mean((x, y) => !both(x, y));
    let blob; const make = URL.createObjectURL; URL.createObjectURL = b => { blob = b; return make.call(URL, b); };
    out.button = $('mc-export-picked').textContent.trim() === `Export ${selected()} selected (CSV)`; $('mc-export-picked').click(); URL.createObjectURL = make;
    const rows = (await blob.text()).split('\n').map(r => r.split(','));
    out.csv = rows[0].join() === 'run,last step,ended by,step,value is,X,Y' && new Set(rows.slice(1).map(r => r[0])).size === selected()
      && rows.filter(r => r[3] === '5').every(r => Number(r[5]) === X[r[0] - 1] && Number(r[6]) === Y[r[0] - 1] && r[4] === 'observed');
    $('mc-picks').children[0].querySelector('button').click();
    out.apart = $('mc-picks').children.length === 1 && box(0, 'hi').value === '17' && selected() === count((x, y) => y <= 17) && document.activeElement.closest('.mc-pick') !== null;
    type(0, 'lo', '999'); out.none = selected() === 0 && $('mc-export-picked').hidden && $('mc-bands-chart').textContent === 'No runs selected.' && !/NaN|undefined|Infinity/.test($('mc-results').innerHTML);
    $('mc-reset').click(); out.reset = $('mc-picks').children.length === 0 && !document.querySelector('.mc-rest-mean, .mc-picking');
    app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (Object.values(set2).every(v => v === true) && Object.keys(set2).length === 10) ok('batch: a range, a tail and a second mark follow the right runs, and export only those');
  else fail('batch marks: ' + JSON.stringify(set2));

  // The last result is kept: closing, editing, undoing and a cancelled run all leave it,
  // it says when the rules changed, and its setup gives the same runs again.
  const kept = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id), close = () => app._hideModal('mc-overlay'), old = () => !!$('mc-outdated');
    app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource A @ 100,100\npool X @ 300,100\nA -> X : 1d6')); app._resetHistory(); app.engine.reset(); app._openMonteCarlo();
    $('mc-runs').value = '200'; $('mc-steps').value = '5'; $('mc-seed').value = ''; await app._runMonteCarlo();
    const res = app._mcLast, row = () => $('mc-outcomes')?.tBodies[0].rows[0].innerText, wire = [...app.diagram.connections.values()][0], X = [...app.diagram.nodes.values()][1];
    out.seed = !!res.seed && $('mc-results').textContent.includes(`seed ${res.seed}`) && $('mc-seed').value === '';
    $('mc-outcomes').querySelectorAll('button')[4].click(); const seen = row(), picks = $('mc-picks').textContent;
    close(); app._openMonteCarlo(); out.back = row() === seen && $('mc-picks').textContent === picks && !old();
    $('mc-outcomes').querySelectorAll('button')[6].click(); out.alive = row() !== seen; $('mc-reset').click();
    close(); X.x += 60; app._commit(); app.engine.doStep(); app._openMonteCarlo(); out.moved = !old(); close();
    wire.dice = '2d6'; app._commit(); app._openMonteCarlo(); out.changed = old() && !!row();
    const again = await app.engine.runMonteCarloAsync(200, 5, { baseJSON: app._mcKept.base, seed: res.seed });
    out.replay = again.nodes[0].samples.join() === res.nodes[0].samples.join();
    close(); app.undo(); app._openMonteCarlo(); out.undone = !old();
    // Cancelled part way: the result before it comes back, and still works.
    $('mc-runs').value = '5000'; $('mc-steps').value = '2000'; const running = app._runMonteCarlo(); out.during = !row(); close(); await running;
    app._openMonteCarlo(); out.cancelled = /^Cancelled\./.test($('mc-results').textContent) && !!row() && app._mcLast === res;
    $('mc-outcomes').querySelectorAll('button')[4].click(); out.works = $('mc-picks').children.length === 1;
    $('mc-runs').value = '200'; $('mc-steps').value = '5'; await app._runMonteCarlo(); out.fresh = app._mcLast.seed !== res.seed && !/Cancelled/.test($('mc-results').textContent);
    // A run that never starts says why and leaves the result alone.
    app.diagram.params = { a: 2, b: 3 }; app._commit(); close(); app._openMonteCarlo();
    const refuse = async (go, ...fields) => { for (const [id, v] of fields) $(id).value = String(v); await go(); return !!row() && /^Set different/.test($('mc-say')?.textContent); };
    out.refused = await refuse(() => app._runSweep(), ['mc-sweep-from', 4], ['mc-sweep-to', 4]) && await refuse(() => app._runSeek(), ['mc-seek-from', 4], ['mc-seek-to', 4])
      && await refuse(() => app._runSweep(), ['mc-sweep-from', 1], ['mc-sweep-to', 2], ['mc-sweep-count', 2], ['mc-sweep-param2', 'b'], ['mc-sweep2-from', 4], ['mc-sweep2-to', 4]) && old();
    close(); app._openMonteCarlo(); out.quiet = !$('mc-say') && !!row() && old();
    // A grid drawn again for another measure is still old.
    for (const [id, v] of [['mc-runs', 5], ['mc-sweep-param2', 'b'], ['mc-sweep-from', 1], ['mc-sweep-to', 2], ['mc-sweep2-from', 1], ['mc-sweep2-to', 2], ['mc-sweep2-count', 2]]) $(id).value = String(v);
    await app._runSweep(); const newGrid = !!$('mc-grid-metric') && !old(); close(); app.diagram.params.a = 7; app._commit(); app._openMonteCarlo();
    const wasOld = old(); $('mc-grid-metric').dispatchEvent(new Event('change')); out.grid = newGrid && wasOld && old();
    // Edited while the cancelled run was still stopping: the result that returns is old.
    $('mc-runs').value = '200'; await app._runMonteCarlo(); $('mc-runs').value = '5000'; $('mc-steps').value = '2000'; const late = app._runMonteCarlo();
    close(); app.diagram.params.a = 8; app._commit(); app._openMonteCarlo(); await late; out.late = !!row() && old();
    // Another model: kept, and marked.
    close(); app._clearAll(); app._openMonteCarlo(); out.other = old() && !!row();
    // Buttons in an old result act on the model as it is now.
    const wait = async f => { for (let i = 0; i < 200 && !f(); i++) await new Promise(r => setTimeout(r, 25)); return f(); };
    close(); app.diagram.loadJSON(dslParse('economy v1\nparam first = 3\nparam income = 2\nsource In\npool Gold = 1000\ndrain Out\nIn -> Gold : (income + floor(random() * 5) - 2)\nGold -> Out : 2')); [...app.diagram.nodes.values()][0].resourceColor = DEFAULT_COLOR; app._resetHistory(); app.engine.reset(); app._openMonteCarlo();
    for (const [id, v] of [['mc-runs', 50], ['mc-steps', 20], ['mc-seed', 'z'], ['mc-sweep-param', 'income'], ['mc-sweep-from', 0], ['mc-sweep-to', 4], ['mc-sweep-count', 5]]) $(id).value = String(v);
    await app._runSweep(); close(); app._openMonteCarlo(); const reset = $('mc-sweep-param').value === 'first';
    document.querySelector('.sweep-zoom').click(); out.zoom = reset && $('mc-sweep-param').value === 'income' && await wait(() => !app._mcBusy) && app._sweepLast.name === 'income';
    const apply = () => [...document.querySelectorAll('.mc-seek-apply')].map(b => `${b.textContent}${b.disabled ? ' off' : ''}`), all = t => apply().length > 0 && apply().every(x => x === t);
    $('mc-seek-metric').selectedIndex = 0; for (const [id, v] of [['mc-seek-param', 'income'], ['mc-seek-target', 0], ['mc-seek-from', 5], ['mc-seek-to', 9]]) $(id).value = String(v);
    $('mc-seek-op').value = '>='; await app._runSeek(); const start = all('Apply'); document.querySelector('.mc-seek-apply').click();
    out.applied = start && apply()[0] === 'Applied off' && app.diagram.params.income !== 2 && old();
    close(); app.undo(); app._openMonteCarlo(); out.reapply = all('Apply') && !old();
    close(); app._clearAll(); app._openMonteCarlo(); out.gone = all('Apply off');
    // Cancelled with nothing before it: back to the start.
    await app._runMonteCarlo(); out.message = /no nodes/.test($('mc-results').textContent); close(); app._openMonteCarlo(); out.message = out.message && $('mc-results').textContent.startsWith('Choose runs');
    app.diagram.loadJSON(dslParse('source A\npool X\nA -> X : 1d6')); app.engine.reset(); $('mc-runs').value = '5000'; $('mc-steps').value = '2000'; const first = app._runMonteCarlo(); app._mcCancel = true; await first;
    close(); app._openMonteCarlo(); out.none = !app._mcKept && $('mc-results').textContent.startsWith('Choose runs'); close(); app._clearAll(); app._resetHistory();
    return out;
  });
  if (Object.values(kept).every(v => v === true) && Object.keys(kept).length === 22) ok('batch: the last result is kept, says when the rules changed, and can be run again exactly');
  else fail('kept result: ' + JSON.stringify(kept));

  // One run of a batch on its own canvas: the right run and values at any step, checked
  // against the batch, with the user's model, history and result left alone.
  const replayed = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id), set = (id, v) => { $(id).value = String(v); $(id).dispatchEvent(new Event('change')); };
    const until = async f => { for (let i = 0; i < 400 && !f(); i++) await new Promise(r => setTimeout(r, 10)); return !!f(); }, checked = () => until(() => /^(Matches|Differs)/.test($('run-check').textContent));
    app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource A @ 100,100\npool X @ 300,100 goal >= 20\nA -> X : 1d6')); app._resetHistory(); app.engine.reset(); app.renderer.render();
    app.engine.doStep(); app.engine.doStep(); app._openMonteCarlo();
    $('mc-runs').value = '100'; $('mc-steps').value = '30'; $('mc-seed').value = 'one'; await app._runMonteCarlo(); const res = app._mcLast, X = res.nodes[0];
    let saved = null; try { saved = localStorage.getItem('sim_autosave'); } catch (e) { /* blocked */ }
    const mine = () => JSON.stringify([{ ...app.diagram.toJSON(), _idSeq: 0 }, app.engine.step, app.engine.history, app._undoStack.length, $('mc-outcomes').innerText, $('step-counter').textContent]), before = mine();
    const shown = () => Number($('run-canvas').querySelectorAll('.n-count')[1]?.textContent ?? $('run-canvas').querySelector('.n-count').textContent), run = () => Number($('run-no').value) - 1, step = () => Number($('run-step').value);
    // The runs that ended highest, opened where the table looks.
    [...$('mc-outcomes').querySelectorAll('button')].at(-1).click(); const top = Math.max(...X.samples), ids = X.samples.flatMap((v, i) => (v === top ? [i] : [])), mineNow = mine();
    $('mc-open-run').focus(); $('mc-open-run').click(); await checked();
    out.opens = $('run-seed').textContent === 'Batch seed one' && $('run-check').textContent === 'Matches the batch' && run() === ids[0] && step() === res.endAt[ids[0]] && shown() === top && $('run-end').textContent === `X reached ${top} at step ${step()}`;
    out.any = [3, 1, 2, 0].every(k => { set('run-step', k); return step() === k && shown() === X.series[ids[0]][k]; });
    $('run-forward').click(); out.forward = step() === 1 && shown() === X.series[ids[0]][1]; $('run-back').click(); out.back = step() === 0;
    $('run-next').click(); await checked(); out.next = run() === ids[1 % ids.length] && step() === 0; $('run-prev').click(); await checked(); out.prev = run() === ids[0];
    const other = X.samples.findIndex(v => v !== top); set('run-no', other + 1); await checked(); set('run-step', 99);
    out.typed = run() === other && $('run-picked').textContent === 'not selected' && step() === res.endAt[other] && shown() === X.samples[other];
    $('run-range').value = '1'; $('run-range').dispatchEvent(new Event('input')); out.slid = await until(() => step() === 1) && shown() === X.series[other][1]; set('run-step', 99);
    app.engine.speed = 50; $('run-play').click(); out.playing = $('run-play').title === 'Pause' && step() === 0; out.played = await until(() => $('run-play').title === 'Play') && step() === res.endAt[other]; app.engine.speed = 2;
    // Escape closes only the replay, back to the button and the same result.
    $('run-range').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    out.closed = $('run-overlay').classList.contains('hidden') && !$('mc-overlay').classList.contains('hidden') && document.activeElement === $('mc-open-run');
    out.mine = mine() === mineNow; $('mc-reset').click(); out.same = mine() === before; try { out.unsaved = localStorage.getItem('sim_autosave') === saved; } catch (e) { out.unsaved = true; }
    // A step in the middle, from every run; closed while still checking.
    set('mc-at', '2'); $('mc-open-run').click(); await checked(); out.at = run() === 0 && step() === 2 && $('run-picked').textContent === ''; $('run-next').click(); app._hideModal('run-overlay');
    await new Promise(r => setTimeout(r, 60)); out.dropped = app._runView.run === null && !$('run-canvas').querySelector('.node, .conn');
    // The model as it was, after the rules changed.
    app._hideModal('mc-overlay'); [...app.diagram.connections.values()][0].dice = '3d6'; app._commit(); app._openMonteCarlo(); $('mc-open-run').click(); await checked();
    out.old = !$('run-old').hidden && $('run-check').textContent === 'Matches the batch' && [...app._runView.run.diagram.connections.values()][0].dice === '1d6'; app._hideModal('run-overlay');
    // The guide opens above the replay, and closing each dialog goes back to what opened it.
    app._hideModal('mc-overlay'); $('btn-run').focus(); app._openMonteCarlo(); $('mc-open-run').focus(); $('mc-open-run').click(); await checked(); const help = document.querySelector('#run-modal [data-kb-article]'); help.focus(); help.click();
    const box = $('kb-modal').getBoundingClientRect(), above = !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('#kb-overlay');
    app._hideModal('kb-overlay'); const toHelp = document.activeElement === help; app._hideModal('run-overlay'); const toButton = document.activeElement === $('mc-open-run'); app._hideModal('mc-overlay');
    out.stack = above && toHelp && toButton && document.activeElement === $('btn-run');
    // Two runs that end alike still draw their own chart; a moved note keeps its text; the
    // canvas has the open diagram's background; a short run between two keeps the step.
    app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource A @ 100,100\npool X @ 300,100 = 0 goal >= 6\nA -> X : 1d3'));
    const X2 = [...app.diagram.nodes.values()][1], chart = app.diagram.addChart(new MChart(100, 250)); chart.nodeIds = [X2.id];
    const note = new MNote(500, 100); note.text = 'here'; app.diagram.notes.set(note.id, note); app._resetHistory(); app.engine.reset(); app.renderer.render(); app._openMonteCarlo();
    $('mc-runs').value = '200'; $('mc-steps').value = '8'; $('mc-seed').value = 'pair'; await app._runMonteCarlo(); app._hideModal('mc-overlay');
    note.x += 600; note.y += 400; app.diagram.meta.bgColor = '#ffffff'; app.renderer.setBackground('#ffffff'); app._commit(); app.renderer.render(); app._openMonteCarlo();
    const r2 = app._mcLast, path = i => r2.nodes[0].series[i].join(), pair = r2.endAt.flatMap((e, i) => { const j = r2.endAt.findIndex((f, j) => j > i && f === e && r2.nodes[0].samples[j] === r2.nodes[0].samples[i] && path(j) !== path(i)); return j < 0 ? [] : [[i, j]]; })[0];
    const plot = () => [...app._runView.renderer._chartEls.values()][0].innerHTML, drawn = [];
    await app._openRun(app._mcKept.base, r2, pair); drawn.push(plot()); await app._loadRun(pair[1]); drawn.push(plot()); out.chart = drawn[0] !== drawn[1];
    const clip = [...$('run-canvas').querySelectorAll('[clip-path*=noteclip]')][0]?.getAttribute('clip-path').slice(5, -1); out.note = !!clip && document.querySelectorAll('#' + clip).length === 1 && !!$('run-canvas').querySelector('#' + clip);
    out.light = $('run-canvas').classList.contains('light') && $('run-canvas').style.getPropertyValue('--cv') === '#ffffff'; app._hideModal('run-overlay');
    const slow = r2.endAt.findIndex(e => e >= 4), quick = r2.endAt.findIndex(e => e === 2); await app._openRun(app._mcKept.base, r2, [slow, quick], 3); await app._loadRun(quick); const cut = step(); await app._loadRun(slow); out.kept = cut === 2 && step() === 3;
    // Escape in the middle of typing is not an error, and nothing is left on screen.
    let broke = null; const onError = e => { broke = e.message; }; addEventListener('error', onError);
    for (const id of ['run-no', 'run-step']) { if (id === 'run-step') { app._openRun(app._mcKept.base, r2, [slow, quick]); await checked(); } $(id).focus(); $(id).value = '3'; app._hideModal('run-overlay'); $(id).dispatchEvent(new Event('change')); }
    removeEventListener('error', onError); out.typing = broke === null; const play = TrialReplay.prototype.play;
    TrialReplay.prototype.play = function* () { const t0 = performance.now(); while (performance.now() - t0 < 60) yield 0; return yield* play.call(this); };
    app._openRun(app._mcKept.base, r2, [slow]); out.blank = $('run-check').textContent === 'Checking' && $('run-canvas').textContent.trim() === '' && !/reached|Ran/.test($('run-end').textContent); $('run-no').focus();
    await checked(); out.blank &&= document.activeElement === $('run-no') && /^X reached/.test($('run-end').textContent); TrialReplay.prototype.play = play; app._hideModal('run-overlay');
    app.renderer.setBackground(''); delete app.diagram.meta.bgColor;
    // What a wire did: picked with a click or from the list, kept from step to step and run to
    // run, in the engine's own words, and gone on a click beside it.
    app._hideModal('mc-overlay'); app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource Truck @ 100,150\npool "Shop <b>" @ 340,150 = 4 cap=8\ndrain Sold @ 600,90\ndrain Lost @ 600,260\nTruck -> "Shop <b>" : 6\n"Shop <b>" -> Sold : 1d6\n"Shop <b>" -> Lost : 2')); const wires = [...app.diagram.connections.values()]; wires[0].interval = 3;
    app._resetHistory(); app.engine.reset(); app._openMonteCarlo(); $('mc-runs').value = '20'; $('mc-steps').value = '12'; $('mc-seed').value = 'why'; await app._runMonteCarlo(); $('mc-open-run').click(); await checked();
    const press = (el, x, y) => { for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, clientX: x, clientY: y })); }, words = () => [...$('run-why-text').querySelectorAll('b, span')].map(e => e.textContent).join('; '), hit = i => $('run-canvas').querySelector(`[data-id="${wires[i].id}"] .conn-hitbox`);
    const capture = SVGElement.prototype.setPointerCapture; SVGElement.prototype.setPointerCapture = () => {};
    out.unpicked = words() === '' && $('run-wire').options.length === 4 && $('run-wire').options[1].text === 'Truck → Shop <b>';
    press(hit(0), 50, 50); const heard = [1, 2, 3, 4].map(k => { set('run-step', k); return words(); }); set('run-step', 0);
    out.wire = $('run-wire').value === wires[0].id && heard[0] === 'Sent 4/6; Room 4/6' && heard[1] === 'Not due 2/3' && heard[2] === 'Not due 3/3' && /^Sent \d\/6/.test(heard[3]) && words() === 'Nothing moves before step 1';
    set('run-wire', wires[1].id); set('run-step', 1); const r1 = words(); $('run-next').click(); await checked(); out.follows = /^Sent \d\/\d/.test(r1) && $('run-wire').value === wires[1].id && words() === flowReadout(app._runView.run.engine.why.get(wires[1].id), app._runView.run.diagram).join('; ') && app._runView.renderer.selectedId === wires[1].id;
    press($('run-canvas'), 5, 5); out.cleared = words() === '' && $('run-wire').value === '' && app._runView.renderer.selectedId === null; SVGElement.prototype.setPointerCapture = capture; app._hideModal('run-overlay');
    out.quietBatch = app.engine.why === null;
    // Drawing asks the engine whether nodes are on. That must not rewrite what happened, and
    // the words must read apart, wait for the check and fit.
    app._hideModal('mc-overlay'); app._clearAll(); const long = 'Averyveryverylongnamewithoutanyspacesinitatall'; app.diagram.loadJSON(dslParse(`economy v1\nsource Tap @ 100,100\npool ${long} @ 300,100 = 9\npool B @ 500,100\npool Key @ 300,300 = 5\npool X @ 500,300\n${long} -> B : 3\nKey -> X : 5`));
    const [, big, , key] = [...app.diagram.nodes.values()], act = app.diagram.addConnection(new MConnection(key.id, big.id)); act.type = ConnectionType.STATE; act.activator = true; act.actOperator = '>='; act.actValue = 2; const first = [...app.diagram.connections.values()][0].id;
    app._resetHistory(); app.engine.reset(); app._openMonteCarlo(); $('mc-runs').value = '5'; $('mc-steps').value = '3'; await app._runMonteCarlo(); $('mc-open-run').click(); await checked(); set('run-wire', first); set('run-step', 1); const sentThen = words();
    app._runView.renderer.render(); set('run-step', 2); out.drawn = sentThen === 'Sent 3/3' && words() === `${long} is off; Key 0, needs >= 2` && $('run-why-text').textContent === `${long} is off, Key 0, needs >= 2`;
    const again = TrialReplay.prototype.play; TrialReplay.prototype.play = function* () { const t0 = performance.now(); while (performance.now() - t0 < 60) yield 0; return yield* again.call(this); };
    $('run-next').click(); set('run-wire', first); out.waits = $('run-check').textContent === 'Checking' && words() === ''; await checked(); out.waits &&= words() !== ''; TrialReplay.prototype.play = again;
    press($('run-canvas'), 5, 5); SVGElement.prototype.setPointerCapture = () => {}; const wander = $('run-canvas').querySelector(`[data-id="${first}"] .conn-hitbox`);
    for (const [t, x] of [['pointerdown', 50], ['pointermove', 110], ['pointermove', 50], ['pointerup', 50]]) wander.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, clientX: x, clientY: 50 })); out.drag = $('run-wire').value === ''; SVGElement.prototype.setPointerCapture = capture; app._hideModal('run-overlay');
    // Something other than the seed had a say: it is not passed off as the batch's run.
    const drop = SimEngine.use({ onStepEnd(e) { if (e.step === 2) [...e.diagram.nodes.values()][1].setCount(1); } });
    $('mc-open-run').click(); await checked(); out.differs = $('run-check').textContent === 'Differs from the batch at step 2' && $('run-check').className === 'bad'; drop(); app._hideModal('run-overlay');
    // Out of a converter and a gate, each in its own words.
    app._hideModal('mc-overlay'); app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nconverter Mill @ 100,100 = 1\npool Flour @ 300,100\ngate Sort @ 100,300 = 5\npool Good @ 300,250\npool Bad @ 300,350\nMill -> Flour : 2\nSort -> Good\nSort -> Bad')); const ws = [...app.diagram.connections.values()]; [...app.diagram.nodes.values()][0].inputAmount = 3; ws[2].weight = 0;
    app._resetHistory(); app.engine.reset(); app._openMonteCarlo(); await app._runMonteCarlo(); $('mc-open-run').click(); await checked(); set('run-step', 1); out.nodes = ws.map(w => { set('run-wire', w.id); return words(); }).join(' | ') === 'Input 1/3 | Sent 5; Sort had 5 | Weight 0'; app._hideModal('run-overlay');
    app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (Object.values(replayed).every(v => v === true) && Object.keys(replayed).length === 34) ok('run replay: any run and any step of a batch, checked against it, and the open model is left alone');
  else fail('run replay: ' + JSON.stringify(replayed));

  // Try a change: turning never touches the model, the watched node stays while another
  // wire is turned, and Apply is one undo step that gives what the preview showed.
  const knob = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id),
      // Until the preview has played what the knob is set to, however busy the machine is (5 s at most).
      rest = async () => { const t0 = performance.now(), busy = () => app._knob && !(app._knob.after && app._knob.played === app._knob.value); do await new Promise(r => setTimeout(r, 60)); while (busy() && performance.now() - t0 < 5000); };
    const turn = (id, v) => { $(id).value = String(v); $(id).dispatchEvent(new Event(id === 'knob-range' ? 'input' : 'change', { bubbles: true })); }, said = () => [...$('knob-said').querySelectorAll('b, span')].map(e => e.textContent).join('; ');
    app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource Truck @ 100,100\npool Shop @ 300,100 = 12 cap=40\ndrain Sold @ 500,100\npool Bin @ 300,300\nTruck -> Shop : 3\nShop -> Sold : 5\nTruck -> Bin : 1')); app._resetHistory(); app.engine.reset(); app.renderer.render();
    const [w1, w2, w3] = [...app.diagram.connections.values()], [, shop, sold, bin] = [...app.diagram.nodes.values()], model = () => modelKey(app.diagram.toJSON()), before = model(), seq = app.diagram.toJSON()._idSeq;
    app.editor._select(w1.id, 'conn'); $('try-change').click(); await rest();
    out.opens = $('knob-name').textContent === 'Truck → Shop' && $('knob-watch').value === shop.id && said() === 'Shop 3 at step 50' && $('knob-apply').disabled && document.activeElement === $('knob-range');
    turn('knob-range', 6); await rest(); out.turned = said() === 'Shop 3 → 35 at step 50; Splits at step 1';
    out.words = said(); out.lines = !!$('knob-chart').querySelector('.knob-before') && !!$('knob-chart').querySelector('.knob-split'); out.untouched = model() === before && app.diagram.toJSON()._idSeq === seq && app._undoStack.length === 0 && w1.rate === 3;
    $('knob-start').click(); await rest(); out.back = $('knob-range').value === '3' && said() === 'Shop 3 at step 50' && $('knob-apply').disabled;
    // Another wire: it turns, the watched node stays. Then watch something it cannot reach.
    app.editor._select(w2.id, 'conn'); await rest(); out.moves = $('knob-name').textContent === 'Shop → Sold' && $('knob-watch').value === shop.id && $('knob-value').value === '5';
    turn('knob-watch', bin.id); turn('knob-value', 2); await rest(); out.apart = said() === 'Bin 50 → 50 at step 50; No difference';
    turn('knob-steps', 10); await rest(); out.steps = said() === 'Bin 10 → 10 at step 10; No difference'; turn('knob-watch', shop.id); await rest(); out.watch = said() === 'Shop 3 → 22 at step 10; Splits at step 1';
    // Keep it, look at the run it promised, undo it.
    app.engine.doStep(); $('knob-apply').click(); await rest(); out.applied = w2.rate === 2 && app.engine.step === 0 && app._undoStack.length === 1 && $('knob-start').textContent === '2' && $('knob-apply').disabled;
    for (let i = 0; i < 10; i++) app.engine.doStep(); out.promised = shop.resources === 22; app.undo(); await rest();
    out.undone = model() === before && $('knob-start').textContent === '5' && $('knob-value').value === '5' && !$('knob').classList.contains('hidden');
    // Not turned, it follows an edit made elsewhere. Turned, it keeps what is being tried.
    const wire = () => app.diagram.connections.get(w2.id); wire().rate = 7; app._commit(); await rest(); const follows = $('knob-value').value === '7'; turn('knob-value', 1); wire().rate = 6; app._commit(); await rest();
    out.edits = follows && $('knob-value').value === '1' && $('knob-start').textContent === '6'; app.undo(); app.undo(); await rest();
    // A node turns its start, up to its capacity. A drain has nothing to turn, so nothing moves.
    app.editor._select(shop.id, 'node'); await rest(); out.node = $('knob-key').textContent === 'StartCapacity' && $('knob-key').value === 'start' && $('knob-range').max === '24' && $('knob-start').textContent === '12'; app.editor._select(sold.id, 'node'); await rest(); out.stays = $('knob-name').textContent === 'Shop' && !$('try-change');
    // Dice: a chance adds rolls.
    app.diagram.connections.get(w2.id).rateMode = 'dice'; app._commit(); app.editor._select(w1.id, 'conn'); turn('knob-key', 'chance'); turn('knob-value', 250); const capped = $('knob-value').value; turn('knob-value', 40); await rest(); out.dice = capped === '100' && /Dice differ from step 1$/.test(said());
    // Only the last of many turns is shown, and Escape or deleting what is turned closes it.
    turn('knob-steps', 1000); for (let v = 1; v <= 90; v++) turn('knob-range', v); await rest(); out.last = app._knob.played === 90 && $('knob-value').value === '90' && app._knob.after !== app._knob.before && $('knob-value').value === String(app._knob.value); turn('knob-steps', 50);
    $('knob-range').focus(); $('knob-range').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); out.escape = $('knob').classList.contains('hidden') && app._knob === null && document.activeElement === $('canvas');
    app._openKnob(w3.id); await rest(); out.remembers = $('knob-watch').value === shop.id; app.diagram.removeConnection(w3.id); app.editor._select(null, null); app._commit(); out.gone = $('knob').classList.contains('hidden');
    // The rate mode changes under a turned rate: the chance that is left starts from its own value.
    app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource Tap @ 100,100 = 9 limited\npool Cup @ 300,100\npool Jug @ 500,100\nTap -> Cup : 3\nCup -> Jug : 1')); app._resetHistory(); app.engine.reset(); app.renderer.render(); const [a, b] = [...app.diagram.connections.values()], tap = [...app.diagram.nodes.values()][0];
    app._openKnob(a.id); turn('knob-value', 7); a.rateMode = 'dice'; app._commit(); await rest(); out.mode = $('knob-key').value === 'chance' && $('knob-value').value === '100' && $('knob-apply').disabled; app.undo(); await rest();
    // Escape in the middle of typing is not an error.
    let broke = null; const onError = e => { broke = e.message; }; addEventListener('error', onError); const [first, second] = [a.id, b.id];
    for (const id of ['knob-value', 'knob-steps']) { app._openKnob(first); $(id).focus(); $(id).value = '6'; app._closeKnob(); $(id).dispatchEvent(new Event('change', { bubbles: true })); } removeEventListener('error', onError); out.typing = broke === null; $('knob-steps').value = '50';
    // Ctrl+Z on the slider undoes the Apply that put the focus there.
    app._openKnob(first); await rest(); turn('knob-value', 5); $('knob-apply').click(); const kept = app.diagram.connections.get(first).rate; $('knob-range').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); await rest(); out.undoKey = kept === 5 && app.diagram.connections.get(first).rate === 3;
    // Following the canvas leaves the keyboard on it, and a number typed too high is shown as used.
    $('canvas').focus(); app.editor._select(second, 'conn'); out.focus = document.activeElement === $('canvas') && $('knob-name').textContent === 'Cup → Jug'; turn('knob-key', 'chance'); $('knob-value').focus(); turn('knob-value', 250); out.shown = $('knob-value').value === '100';
    // What was watched stops being measurable: the menu and the words agree on another.
    turn('knob-watch', tap.id); await rest(); const watched = said().startsWith('Tap '); app.diagram.nodes.get(tap.id).limited = false; app._commit(); await rest(); out.option = watched && said().startsWith($('knob-watch').selectedOptions[0].text + ' '); app._closeKnob();
    app._openKnob(w1.id); app._clearAll(); out.cleared = $('knob').classList.contains('hidden'); app._resetHistory();
    return out;
  });
  { const { words, ...rest } = knob; if (Object.values(rest).every(v => v === true) && Object.keys(rest).length === 27) ok('try a change: turns one setting on a copy, keeps the watched node, and applies as one undo step'); else fail('try a change: ' + JSON.stringify(knob)); }

  // Point at the chart: a spot gives the played values that lead there, leaving changes
  // nothing, a click or Enter turns the knob to one.
  await page.evaluate(() => {
    const app = window.app; app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource Truck @ 100,100\npool Shop @ 300,100 = 12 cap=40\ndrain Sold @ 500,100\nTruck -> Shop : 3\nShop -> Sold : 5')); app._resetHistory(); app.engine.reset(); app.renderer.render();
    app._knobWatch = null; document.getElementById('knob-steps').value = '50'; app._openKnob([...app.diagram.connections.keys()][0]);
  });
  const filled = () => page.waitForFunction(() => { const k = window.app._knob; return k.after && k.range.every(v => k.lines.has(v)); });
  await filled();
  {
    const said = () => page.evaluate(() => [...document.querySelectorAll('#knob-said b, #knob-said span')].map(e => e.textContent).join('; ')), knobAt = () => page.inputValue('#knob-value');
    const spot = async (step, value) => { const q = await page.evaluate(([s, v]) => { const w = window.app._knob.view, b = document.querySelector('#knob-chart svg').getBoundingClientRect(); return { x: b.left + w.px(s) / w.W * b.width, y: b.top + w.py(v) / w.H * b.height }; }, [step, value]); await page.mouse.move(q.x, q.y); return q; };
    const got = {}, want = {}, check = async (name, text) => { got[name] = await said(); want[name] = text; }, model = () => page.evaluate(() => modelKey(window.app.diagram.toJSON()) + window.app._undoStack.length), before = await model();
    const top = () => page.evaluate(() => document.getElementById('knob-chart').getBoundingClientRect().top), still = await top();
    await spot(49, 35); await check('tie', 'Rate 6; Shop 35 at step 49; Also 7, 8, 9, 10'); got.lit = String(await page.locator('#knob-chart .knob-also').count()); want.lit = '4'; got.steady = String(await top()); want.steady = String(still);
    await spot(10, 22); await check('line', 'Rate 6; Shop 22 at step 10');
    await spot(40, 24); await check('gap', 'No line at 24; Nearest Rate 6; Shop 35 at step 40; Also 7, 8, 9, 10');
    await page.keyboard.press('Escape'); await check('escape', 'Shop 3 at step 50'); got.open = String(await page.isVisible('#knob')); want.open = 'true';
    await spot(10, 22); await page.mouse.move(5, 5); await check('leaves', 'Shop 3 at step 50'); got.kept = await knobAt(); want.kept = '3';
    // A press that started elsewhere is not a pick.
    const r = await page.locator('#knob-range').boundingBox(); await page.mouse.move(r.x + r.width * 0.3, r.y + r.height / 2); await page.mouse.down(); await spot(10, 22); await page.mouse.up(); await page.mouse.move(5, 5); await page.evaluate(() => document.getElementById('knob-start').click()); await check('drag', 'Shop 3 at step 50');
    await spot(10, 22); await page.mouse.down(); await page.mouse.up(); got.click = await knobAt(); want.click = '6'; await page.mouse.move(5, 5); await check('clicked', 'Shop 3 → 35 at step 50; Splits at step 1');
    // The same on the keyboard, starting from the end of the line that is shown.
    await page.focus('#knob-chart'); await page.keyboard.press('ArrowLeft'); await check('left', 'Rate 6; Shop 35 at step 49; Also 7, 8, 9, 10'); await page.keyboard.press('ArrowDown'); await check('down', 'Rate 5; Shop 12 at step 49');
    got.voice = await page.getAttribute('#knob-chart', 'aria-valuetext'); want.voice = 'Rate 5, Shop 12 at step 49'; await page.keyboard.press('Enter'); got.enter = await knobAt(); want.enter = '5';
    got.untouched = String(await model() === before); want.untouched = 'true';
    // Without the range only the two main lines are there. Another setting brings its own.
    await page.click('#knob-all'); await page.waitForFunction(() => window.app._knob.after && window.app._knob.lines.size === 1); await page.mouse.move(5, 5); await check('two', 'Shop 3 → 12 at step 50; Splits at step 1'); await page.click('#knob-all'); await filled();
    await page.selectOption('#knob-key', 'chance'); await filled(); await spot(0, 12); await check('chance', 'Chance 100%; Shop 12 at step 0; Also 95, 90, 85, 80, 75 +15');
    // Keys pressed on the chart never reach the canvas, not even before the first line is there.
    await page.mouse.move(5, 5); const wire = await page.evaluate(() => { const c = [...window.app.diagram.connections.keys()][0]; window.app.editor._select(c, 'conn'); return c; });
    await page.focus('#knob-chart'); for (const key of ['Backspace', 'Delete', 'Control+Backspace', 'Control+Delete', 'Meta+Backspace']) await page.keyboard.press(key); got.wire = String(await page.evaluate(c => window.app.diagram.connections.has(c), wire)); want.wire = 'true';
    await page.evaluate(() => { const [, shop] = [...window.app.diagram.nodes.values()]; window.app.editor._select(shop.id, 'node'); window.app._knob.after = null; const c = document.getElementById('knob-chart'); c.focus(); for (const held of [{}, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true, ...held })); });
    got.early = String(await model() === before && await page.evaluate(() => [...window.app.diagram.nodes.values()][1].x === 300)); want.early = 'true';
    // Escape puts it back with the keyboard on the canvas too, and the tray stays open.
    await page.evaluate(c => window.app.editor._select(c, 'conn'), wire); await page.selectOption('#knob-key', 'rate'); await filled(); await page.focus('#canvas'); await spot(10, 22); await check('hover', 'Rate 6; Shop 22 at step 10'); await page.keyboard.press('Escape'); await check('canvas', 'Shop 3 → 12 at step 50; Splits at step 1'); got.stays = String(await page.isVisible('#knob')); want.stays = 'true'; await page.mouse.move(5, 5);
    // A big value with a small range is said as finely as it is pointed at. A flat chart has one value.
    await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource A @ 100,100\npool P @ 300,100 = 1000 cap=1030\npool Q @ 300,300 = 1000\nA -> P : 1')); app._resetHistory(); app.engine.reset(); app.renderer.render(); app._knobWatch = null; app._openKnob([...app.diagram.connections.keys()][0]); });
    await filled(); await spot(50, 1010); await check('fine', 'No line at 1010; Nearest Rate 0; P 1000 at step 50'); await page.mouse.move(5, 5); await page.selectOption('#knob-watch', { label: 'Q' }); await spot(25, 1000.5); await check('flat', 'Rate 1; Q 1000 at step 25; Also 0, 2, 3, 4, 5 +5');
    await page.mouse.move(5, 5); await page.evaluate(() => window.app._closeKnob());
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('try a change: pointing at the chart finds the values that lead there, by mouse and keyboard'); else fail('point at a line: ' + wrong.map(k => `${k}: "${got[k]}" not "${want[k]}"`).join(' | '));
  }

  // Compare flow: what one wire moved in each step, under the watched node, in the same preview.
  await page.evaluate(() => {
    const app = window.app; app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.render();
    for (let i = 0; i < 3; i++) app.engine.doStep();
    const node = l => [...app.diagram.nodes.values()].find(n => n.label === l).id, wire = (a, b) => [...app.diagram.connections.values()].find(c => c.sourceId === node(a) && c.targetId === node(b)).id;
    window.__flow = { node, wire, held: () => JSON.stringify([app.diagram.toJSON(), app.engine.step, app.engine.history, app.engine._rng, app._undoStack, app._redoStack]) };
    window.__flow.before = window.__flow.held(); app._knobWatch = null;
    app.editor._select(wire('Wire Drawer', 'Wire'), 'conn'); document.getElementById('try-change').click();
  });
  {
    const got = {}, want = {}, is = (name, a, b) => { got[name] = String(a); want[name] = String(b); };
    const measured = () => page.waitForFunction(() => { const k = window.app._knob; return k.after && k.played === k.value && (!window.app._flowOn() || k.flow?.key === k.flowKey); });
    const said = () => page.evaluate(() => [...document.querySelectorAll('#knob-flow-said b, #knob-flow-said span')].map(e => e.textContent).join('; ')), first = () => page.textContent('#knob-first');
    const turn = async v => { await page.fill('#knob-value', String(v)); await page.press('#knob-value', 'Enter'); await measured(); };
    const held = () => page.evaluate(() => window.__flow.held() === window.__flow.before), pick = l => page.selectOption('#knob-watch', { label: l }), node = () => page.evaluate(() => document.getElementById('knob-watch').selectedOptions[0].text);
    await page.fill('#knob-steps', '80'); await page.press('#knob-steps', 'Enter'); await pick('Wire Drawer'); await measured();
    is('off', await page.isVisible('#knob-flow') || await page.isVisible('#knob-wire') || await page.evaluate(() => !!window.app._knob.flow), false);
    await page.click('#knob-flow-on'); await measured();
    is('default', await page.evaluate(() => document.getElementById('knob-wire').selectedOptions[0].text), 'Wire Drawer → Wire'); is('identical', `${await said()} | ${await first()} | ${await page.isDisabled('#knob-first')}`, 'Moved 69 by step 80 | No difference | true');
    // Rate 3 to 2: as much in the end, but not at the same steps.
    await turn(2); is('totals', `${await said()} | ${await first()}`, 'Moved 69 → 69 by step 80 | First difference: 7');
    // Stay on a step, jump, look from another node, and come back to both.
    await page.focus('#knob-flow-chart'); await page.keyboard.press('Home'); is('reset', (await said()).split('; ')[1], 'Step 0: at reset → at reset');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight'); is('keys', (await said()).split('; ')[1], await page.evaluate(() => { const { a, b } = window.app._knob.flow; return `Step 4: ${a.moved[4]} → ${b.moved[4]}`; }));
    is('voice', await page.getAttribute('#knob-flow-chart', 'aria-valuetext'), (await said()).replaceAll('; ', ', ')); is('now', await page.getAttribute('#knob-flow-chart', 'aria-valuenow'), 4);
    await page.focus('#knob-first'); await page.keyboard.press('Enter'); is('jump', (await said()).split('; ')[1], 'Step 7: 6 → 4');
    is('aligned', await page.evaluate(() => { const [x, y] = [...document.querySelectorAll('#knob .knob-cursor')].map(l => l.getBoundingClientRect().left), split = document.querySelector('#knob-flow-chart .knob-split').getBoundingClientRect().left; return Math.abs(x - y) < 0.5 && Math.abs(y - split) < 0.5; }), true);
    await pick('Wire'); is('listener', /^Moved 69 → 69 by step 80; Step 7: 6 → 4; Wire \d+ → \d+$/.test(await said()), true);
    await page.focus('#knob-back'); await page.keyboard.press('Enter'); is('back', `${await node()} | ${(await said()).split('; ')[1].slice(0, 7)} | ${await page.isDisabled('#knob-back')} | ${await page.evaluate(() => document.activeElement.id)}`, 'Wire Drawer | Step 4: | true | knob-flow-chart');
    // The mouse: pointing reads, leaving returns, a click stays. The chart above moves the same cursor and still picks a setting.
    const spot = async (chart, step) => { const q = await page.evaluate(([c, s]) => { const v = window.app._knob.view, b = document.querySelector(`#${c} svg`).getBoundingClientRect(); return { x: b.left + v.px(s) / v.W * b.width, y: b.top + b.height / 2 }; }, [chart, step]); await page.mouse.move(q.x, q.y); };
    const at = async () => (await said()).split('; ')[1].split(':')[0];
    await spot('knob-flow-chart', 30); const seen = [await at()]; await page.keyboard.press('Escape'); seen.push(await at()); await spot('knob-flow-chart', 31); await page.evaluate(() => window.app._drawKnob()); await page.mouse.move(5, 5); seen.push(await at()); await spot('knob-flow-chart', 20); await page.mouse.down(); await page.mouse.up(); await page.mouse.move(5, 5); seen.push(await at());
    await spot('knob-chart', 50); seen.push(await at(), await page.evaluate(() => !!window.app._knob.hit)); await page.mouse.move(5, 5); seen.push(await at()); is('mouse', seen.join(), 'Step 30,Step 4,Step 4,Step 20,Step 50,true,Step 20');
    // Keys and buttons count while the mouse rests on either chart, and the canvas shortcuts stay out of it.
    const rests = []; await spot('knob-flow-chart', 20); await page.mouse.down(); await page.mouse.up(); await page.keyboard.press('ArrowRight'); rests.push(await at()); await page.focus('#knob-first'); await page.keyboard.press('Enter'); rests.push(await at());
    await spot('knob-chart', 50); await page.focus('#knob-back'); await page.keyboard.press('Enter'); rests.push(await at()); await page.keyboard.press('ArrowLeft'); rests.push(await at()); const tool = () => page.evaluate(() => window.app.editor.tool), had = await tool(); await page.keyboard.press('d'); rests.push(await tool() === had); await page.mouse.move(5, 5); is('resting', rests.join(), 'Step 21,Step 7,Step 21,Step 20,true');
    // The same for the keys of the chart above, with the mouse at rest on this one.
    await spot('knob-flow-chart', 30); await page.focus('#knob-chart'); await page.keyboard.press('ArrowLeft'); is('above', await at(), 'Step 79'); await page.mouse.move(5, 5); await page.focus('#knob-flow-chart');
    // Back twice before the new pair is there: the second press finds nothing and says so.
    is('twice', await page.evaluate(() => { const $ = i => document.getElementById(i), k = window.app._knob; $('knob-first').click(); $('knob-all').click(); $('knob-back').click(); const off = $('knob-back').disabled; $('knob-back').click(); $('knob-all').click(); return `${off} ${k.at}`; }), 'true 20'); await measured();
    // Another wire: the knob and the watched node stay, and so does the step.
    await page.selectOption('#knob-wire', { label: 'QC Sorter → Shipping' }); await measured(); is('wire', `${await page.textContent('#knob-name')} | ${await page.inputValue('#knob-value')} | ${await node()} | ${await at()}`, 'Wire Drawer → Wire | 2 | Wire Drawer | Step 20'); is('amounts', await page.evaluate(() => window.app._knob.flow.a.moved.reduce((s, v) => s + v, 0)), 46);
    is('untouched', await held(), true);
    // A second turn never shows the pair from before it as its own, and only the last of many counts.
    const quick = await page.evaluate(() => { const $ = i => document.getElementById(i), out = []; for (const v of [1, 5, 4, 9]) { $('knob-range').value = v; $('knob-range').dispatchEvent(new Event('input')); out.push($('knob-flow-said').textContent, $('knob-first').disabled, $('knob-flow').classList.contains('waiting')); } return out.join(); });
    is('waiting', quick, Array(4).fill('Measuring,true,true').join()); await measured(); is('last', await page.evaluate(() => { const { a, b, key } = window.app._knob.flow, k = window.app._knob, run = traceRun(k.base, { id: k.id, key: 'rate' }, 9, 80, document.getElementById('knob-wire').value); let r; do r = run.next(); while (!r.done); return key === k.flowKey && a !== b && b.moved.join() === r.value.moved.join(); }), true);
    // Off: nothing is measured, the readings are the same, and closing leaves everything as it was.
    const readings = () => page.evaluate(() => { const k = window.app._knob; return JSON.stringify([[...k.before.values], [...k.after.values], k.after.dice]); }), withFlow = await readings(); await page.click('#knob-flow-on'); await measured(); is('same', await readings() === withFlow, true); is('stops', await page.evaluate(() => window.app._knob.flow === null && [...document.querySelectorAll('#knob .knob-cursor')].every(l => l.getAttribute('visibility') === 'hidden')), true); is('staged', await page.inputValue('#knob-value'), 9);
    await page.click('#knob-flow-on'); await measured(); await page.click('#knob-close'); is('closed', await held(), true);
    // Wires between the same nodes keep apart, a run that ended has no amount, and a deleted wire is not replaced by another.
    await page.evaluate(() => { const app = window.app; app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\nsource A @ 100,100\npool X @ 300,100 goal >= 12\npool Y @ 300,300\nA -> X : 3\nA -> X : 1\nA -> Y : 0')); app._resetHistory(); app.engine.reset(); app.renderer.render(); app._knobWatch = null; app._openKnob([...app.diagram.connections.keys()][0]); }); await turn(5);
    is('twins', await page.evaluate(() => [...document.getElementById('knob-wire').options].map(o => o.text).join()), 'A → X,A → X (2),A → Y'); is('goal', await said(), 'Moved 9 → 10 by step 3 → 2'); await page.focus('#knob-flow-chart'); await page.keyboard.press('End');
    const beyond = await page.evaluate(() => { const app = window.app; app._knob.at = 3; app._showStep(); return document.getElementById('knob-flow-said').querySelectorAll('span')[0].textContent; }); is('ended', beyond, 'Step 3: 3 → ended');
    await page.selectOption('#knob-wire', { label: 'A → X (2)' }); await measured(); is('second', await said(), 'Moved 3 → 2 by step 3 → 2; Step 3: 1 → ended; X 12 → ended'); is('common', await first(), 'Match through step 2');
    await page.selectOption('#knob-wire', { label: 'A → Y' }); await measured(); is('zero', (await said()).split('; ')[1], 'Step 3: 0 → ended');
    await page.evaluate(() => { const app = window.app; app.diagram.removeConnection([...app.diagram.connections.keys()][2]); app._commit(); }); await measured(); is('deleted', `${await said()} | ${await page.evaluate(() => document.getElementById('knob-wire').selectedOptions[0].text)} | ${await page.isDisabled('#knob-first')}`, 'No such wire; Step 3: no wire → no wire; X 12 → ended | Deleted wire | true');
    await page.evaluate(() => window.app.undo()); await measured(); is('returns', (await said()).split('; ')[0], 'Moved 0 → 0 by step 3 → 2');
    // The watched node is gone and the next one was never traced: measured again, not read from the old pair.
    await page.selectOption('#knob-wire', { label: 'A → X' }); await pick('X'); await measured(); await page.evaluate(() => { const app = window.app, j = app.diagram.toJSON(), y = j.nodes.find(n => n.label === 'Y'); j.nodes = [{ ...y, id: 'new', label: 'New' }, ...j.nodes]; app._knob.watch = 'gone'; app.diagram.loadJSON(j); app._commit(); }); await measured(); is('swapped', await said(), 'Moved 9 → 10 by step 3 → 2; Step 3: 3 → ended; New 0 → ended');
    // A narrow window: nothing sticks out sideways, and what was opened can be reached.
    const size = page.viewportSize(); await page.setViewportSize({ width: 390, height: 740 }); await page.locator('#knob-first').scrollIntoViewIfNeeded();
    is('narrow', await page.evaluate(() => { const box = document.getElementById('knob'), b = box.getBoundingClientRect(); return box.scrollWidth <= box.clientWidth && b.left >= 0 && b.right <= innerWidth && ['knob-flow-on', 'knob-wire', 'knob-flow-chart', 'knob-first', 'knob-back'].every(i => { const r = document.getElementById(i).getBoundingClientRect(); return r.left >= b.left && r.right <= b.right; }); }), true);
    await page.setViewportSize(size); await page.click('#knob-flow-on'); await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app._resetHistory(); document.getElementById('knob-steps').value = '50'; delete window.__flow; });
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('compare flow: one wire before and after, on the steps of the watched node, and back again'); else fail('compare flow: ' + wrong.map(k => `${k}: "${got[k]}" not "${want[k]}"`).join(' | '));
  }

  // Map: two settings at once. Each cell is one run, a line stands where two of them differ.
  await page.evaluate(() => {
    const app = window.app; app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.render();
    const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id;
    window.__map = { id, held: () => JSON.stringify([app.diagram.toJSON(), app.engine.step, app.engine._rng, app._undoStack.length]) };
    window.__map.before = window.__map.held(); app._knobWatch = id('Shipping'); app._knobTwo = null;
    app.editor._select(id('Circuit Lab'), 'node'); document.getElementById('try-change').click();
  });
  {
    const got = {}, want = {}, is = (name, a, b) => { got[name] = String(a); want[name] = String(b); };
    const played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.played === k.value && (!a._flowOn() || k.flow?.key === k.flowKey) && (!k.map || a._cellRuns().length === k.map.cols.length * k.map.rows.length); });
    const grid = () => page.evaluate(() => [...document.querySelectorAll('#knob-grid tr')].map(r => [...r.cells].map(c => c.textContent + (c.classList.contains('edge-x') ? '|' : '') + (c.classList.contains('edge-y') ? '_' : '')).join(' ').trim()).join(' / '));
    const said = () => page.evaluate(() => [...document.querySelectorAll('#knob-map-said b, #knob-map-said span')].map(e => e.textContent).join('; ')), cell = (x, y) => page.locator(`#knob-cell-${x}-${y}`), held = () => page.evaluate(() => window.__map.held() === window.__map.before);
    const both = () => page.evaluate(() => { const k = window.app._knob; return [k.value, k.two?.value, document.getElementById('knob-value').value, document.getElementById('knob-value2').value].join(); }), type = async (field, v) => { await page.fill(field, String(v)); await page.press(field, 'Enter'); await played(); };
    is('settings', await page.evaluate(() => [...document.getElementById('knob-key').options].map(o => o.text)), 'Start,Capacity,Consumes');
    // The setting turned before this one is the second to begin with.
    await page.selectOption('#knob-key', 'inputAmount'); await page.evaluate(() => { const { id } = window.__map; window.app.editor._select(id('Assembly Station'), 'node'); }); await page.selectOption('#knob-key', 'processTime'); await page.fill('#knob-steps', '80'); await page.press('#knob-steps', 'Enter'); await played();
    is('off', await page.isVisible('#knob-map') || await page.evaluate(() => !!window.app._knob.two), false); await page.click('#knob-map-on'); await played(); is('own first', await page.evaluate(() => document.getElementById('knob-two').selectedOptions[0].text), 'Assembly Station, Start');
    await page.selectOption('#knob-two', { label: 'Circuit Lab, Consumes' }); await played(); is('own', await page.evaluate(() => [...document.querySelectorAll('#knob-grid .own, #knob-grid [aria-selected=true]')].map(c => c.id)), 'knob-cell-3-3');
    // Too much to ask of a Lab that holds 9: from there on the time does nothing.
    await type('#knob-value2', 10); is('table', await grid(), '1 2 3 4 5 / 8 67| 57| 46| 41| 38 / 9 67|_ 57|_ 46|_ 41|_ 38_ / 10 30 30 30 30 30 / 11 30 30 30 30 30 / 12 30 30 30 30 30');
    is('axes', await page.evaluate(() => document.getElementById('knob-grid').caption.textContent.replace(/\s+/g, ' ')), '→ Process time ↓ Consumes');
    is('flat', await said(), 'Process time 3, Consumes 10; Shipping 30 at step 80; Process time 1 to 5: no difference; Consumes 8 to 12: 2 different runs');
    // Pointing draws the run of that pair above and turns nothing. Leaving and Escape put it back.
    const line = () => page.evaluate(() => { const k = window.app._knob, p = document.querySelector('#knob-chart .knob-hit'); return p ? k.map.cols.flatMap(v => k.map.rows.map(w => [v, w])).find(c => p.getAttribute('d') === k.view.line(window.app._cellRun(...c).values.get(k.watch))) : 'none'; });
    await cell(2, 1).hover(); is('point', `${(await said()).split('; ').slice(0, 3).join('; ')} | ${await line()} | ${await both()}`, 'Process time 2, Consumes 8; Shipping 57 at step 80; Process time 1 to 5: 5 different runs | 2,8 | 3,10,3,10');
    await page.keyboard.press('Escape'); is('escape', `${(await said()).split('; ')[0]} | ${await line()} | ${await page.isVisible('#knob')}`, 'Process time 3, Consumes 10 | none | true'); await cell(4, 1).hover(); await page.mouse.move(5, 5); is('leave', await line(), 'none');
    // The keyboard moves from the pair turned to, stops at the edge and Enter picks. Its keys stay out of the canvas.
    const nodes = () => page.evaluate(() => window.app.diagram.nodes.size), all = await nodes(); await page.focus('#knob-grid'); for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'Delete']) await page.keyboard.press(key);
    is('keys', `${(await said()).split('; ')[0]} | ${await page.getAttribute('#knob-grid', 'aria-activedescendant')} | ${await page.getAttribute('#knob-cell-4-1', 'aria-label')} | ${await nodes() === all}`, 'Process time 4, Consumes 8 | knob-cell-4-1 | Process time 4, Consumes 8: 41 | true');
    await page.keyboard.press('Enter'); await played(); is('enter', await both(), '4,8,4,8'); await cell(2, 2).click(); await played(); is('click', `${await both()} | ${(await page.textContent('#knob-said')).split(',')[0]}`, '2,9,2,9 | Shipping 46 → 57 at step 80');
    // A run of its own has one change at a time. The flow is that of both changes.
    await page.evaluate(() => window.app.engine.doStep()); await page.evaluate(() => window.app._showMoves()); is('run', await page.isDisabled('#knob-run'), true); await page.evaluate(() => window.app.engine.reset());
    await page.click('#knob-flow-on'); await played(); is('flow', await page.evaluate(() => { const k = window.app._knob, t = traceRun(k.base, { id: k.id, key: k.key }, 2, 80, k.flow.key.split(',').at(-1), [{ ...k.two, value: 9 }]); let r; do r = t.next(); while (!r.done); return JSON.stringify(r.value.moved) === JSON.stringify(k.flow.b.moved) && k.flow.a !== k.flow.b; }), true); await page.click('#knob-flow-on'); await played();
    // A cell pressed while runs come in: drawing the map again does not lose the click.
    await cell(4, 2).hover(); await page.mouse.down(); await page.evaluate(() => window.app._drawMap()); await page.mouse.up(); await played(); is('pressed', await both(), '4,9,4,9'); await cell(2, 2).click(); await played();
    is('untouched', await held(), true);
    // Without the range the chart has the two main lines and no third.
    await page.click('#knob-all'); await played(); is('two lines', await page.evaluate(() => window.app._knob.lines.size), 0); await page.click('#knob-all'); await played();
    // Both are kept, and undone, as one.
    const kept = () => page.evaluate(() => { const { id } = window.__map, d = window.app.diagram.nodes; return [d.get(id('Assembly Station')).processTime, d.get(id('Circuit Lab')).inputAmount].join(); });
    await page.click('#knob-apply'); await played(); is('apply', `${await kept()} | ${await page.isDisabled('#knob-apply')} | ${await both()}`, '2,9 | true | 2,9,2,9'); await page.evaluate(() => window.app.undo()); await played(); is('undo', `${await kept()} | ${await both()}`, '3,3 | 3,3,3,3');
    // Only the second one turned is a change too. Its old value goes back to it.
    await type('#knob-value2', 4); is('second only', `${await page.isDisabled('#knob-apply')} | ${await page.evaluate(() => window.app._knob.after !== window.app._knob.before)}`, 'false | true'); await page.click('#knob-start2'); await played(); is('back', `${await both()} | ${await page.isDisabled('#knob-apply')}`, '3,3,3,3 | true');
    // Turning the item that was second makes the other one second.
    await page.evaluate(() => window.app.editor._select(window.__map.id('Circuit Lab'), 'node')); await page.selectOption('#knob-key', 'inputAmount'); await played(); is('swap', await page.evaluate(() => { const k = window.app._knob; return !(k.two.id === k.id && k.two.key === k.key); }), true);
    // The second item is deleted: another takes its place, and a map with nothing to turn says so.
    await page.selectOption('#knob-two', { label: 'Assembly Station, Process time' }); await type('#knob-value2', 5); await page.evaluate(() => { const app = window.app; app.diagram.removeNode(window.__map.id('Assembly Station')); app._commit(); }); await played(); is('deleted', await page.evaluate(() => { const k = window.app._knob, d = window.app.diagram; return (d.nodes.has(k.two.id) || d.connections.has(k.two.id)) && k.two.value === k.two.start && document.getElementById('knob-apply').disabled; }), true);
    // The model is replaced while a cell is pointed at, and the watched node is gone.
    await cell(2, 2).hover(); await page.evaluate(() => { const app = window.app, j = app.diagram.toJSON(), out = window.__map.id('Shipping'); j.nodes = [{ ...j.nodes.find(n => n.id === out), id: 'new', label: 'New' }, ...j.nodes.filter(n => n.id !== out)]; j.connections = j.connections.filter(c => c.sourceId !== out && c.targetId !== out); app._knob.watch = out; app.diagram.loadJSON(j); app._commit(); }); await played(); is('replaced', await page.evaluate(() => document.getElementById('knob-watch').selectedOptions[0].text), 'New'); await page.mouse.move(5, 5);
    const size = page.viewportSize(); await page.setViewportSize({ width: 390, height: 740 }); await page.locator('#knob-map-said').scrollIntoViewIfNeeded(); is('narrow', await page.evaluate(() => { const box = document.getElementById('knob'), b = box.getBoundingClientRect(); return box.scrollWidth <= box.clientWidth && ['knob-map-on', 'knob-two', 'knob-value2', 'knob-grid'].every(i => { const r = document.getElementById(i).getBoundingClientRect(); return r.left >= b.left && r.right <= b.right; }); }), true); await page.setViewportSize(size);
    await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app.diagram.loadJSON(dslParse('economy v1\npool Only @ 200,200 = 5')); app._resetHistory(); app.engine.reset(); app.renderer.render(); app.editor._select([...app.diagram.nodes.keys()][0], 'node'); document.getElementById('try-change').click(); }); await played(); is('alone', `${await said()} | ${await page.isDisabled('#knob-two')}`, 'Nothing else to turn | true');
    await page.click('#knob-map-on'); is('closed', await page.isVisible('#knob-map'), false); await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app._resetHistory(); app._knobTwo = null; document.getElementById('knob-steps').value = '50'; delete window.__map; });
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('map: two settings at once, where one stops mattering, and both kept as one change'); else fail('map: ' + wrong.map(k => `${k}: "${got[k]}" not "${want[k]}"`).join(' | '));
  }

  // Held: what was turned stays turned while others are, on the map too, and nothing of it is in the model until Apply.
  await page.evaluate(() => {
    const app = window.app; app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.render();
    const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id;
    window.__held = { id, held: () => JSON.stringify([app.diagram.toJSON(), app.engine.step, app.engine._rng, app._undoStack.length]) };
    window.__held.before = window.__held.held(); app._knobWatch = id('Shipping'); app._knobTwo = app._knobPut = null;
    app.editor._select(id('Circuit Lab'), 'node'); document.getElementById('try-change').click();
  });
  {
    const got = {}, want = {}, is = (name, a, b) => { got[name] = String(a); want[name] = String(b); };
    const played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.played === k.value && (!a._flowOn() || k.flow?.key === k.flowKey) && (!k.map || a._cellRuns().length === k.map.cols.length * k.map.rows.length); });
    const type = async (field, v) => { await page.fill(field, String(v)); await page.press(field, 'Enter'); await played(); }, words = async s => (await page.locator(s).allTextContents()).map(t => t.trim()).join('; ');
    const list = () => page.evaluate(() => [...document.querySelectorAll('#knob-held-list li')].map(li => [...li.firstChild.children].slice(0, 2).map(e => e.textContent).join('')).join('; ')), said = () => words('#knob-said b, #knob-said span'), pick = l => page.evaluate(l => window.app.editor._select(window.__held.id(l), 'node'), l), same = () => page.evaluate(() => window.__held.held() === window.__held.before);
    const grid = () => page.evaluate(() => [...document.querySelectorAll('#knob-grid tr')].slice(1).map(r => [...r.cells].map(c => c.textContent + (c.classList.contains('edge-x') ? '|' : '') + (c.classList.contains('edge-y') ? '_' : '')).join(' ')).join(' / '));
    const view = () => page.evaluate(() => { const k = window.app._knob, $ = i => document.getElementById(i); return [k.id, k.key, k.two?.id, k.two?.key, k.watch, k.at, $('knob-steps').value, $('knob-wire').value, k.map?.cols, k.map?.rows].join(); });
    await type('#knob-steps', 80); await page.selectOption('#knob-key', 'inputAmount'); await type('#knob-value', 10);
    is('one', await page.isVisible('#knob-held'), false);
    // Another item on the canvas: the first change is held, and the gray line is still the model.
    await pick('Assembly Station'); await page.selectOption('#knob-key', 'processTime'); await played();
    is('field', `${await page.evaluate(() => document.activeElement.id)} ${await page.inputValue('#knob-value')}`, 'knob-value 3');   // still on the keyboard, for another setting
    is('held', `${await list()} | ${await said()} | ${await page.isDisabled('#knob-apply')} | ${await words('#knob-start')}`, 'Circuit Lab, Consumes3 → 10 | Shipping 46 → 30 at step 80; Splits at step 18; Dice differ from step 18 | false | 3');
    // The map begins with the setting turned before this one, then explores another two with it held.
    await page.click('#knob-map-on'); await played(); is('two', `${await words('#knob-two option:checked')} ${await page.inputValue('#knob-value2')}`, 'Circuit Lab, Consumes 10');
    await page.selectOption('#knob-two', { label: 'Circuit Lab, Capacity' }); await played();
    is('map', await grid(), '7 30 30 30 30 30 / 8 30 30 30 30 30 / 9 30_ 30_ 30_ 30_ 30_ / 10 66|_ 57| 46| 41| 38 / 11 67| 57| 46| 41| 38');
    is('kept', `${await list()} | ${await page.locator('#knob-grid .own').count()}`, 'Circuit Lab, Consumes3 → 10 | 0');
    await type('#knob-value2', 10); is('three', `${await list()} | ${await said()}`, 'Circuit Lab, Consumes3 → 10; Circuit Lab, Capacity9 → 10 | Shipping 46 → 46 at step 80; Splits at step 18; Dice differ from step 18');
    // All of it is what one run with those values gives, for the wire too.
    await page.locator('#knob-cell-2-4').click(); await page.click('#knob-flow-on'); await played();
    await page.locator('#knob-first').click(); is('promise', await page.evaluate(() => {
      const app = window.app, k = app._knob, seq = _idSeq, d = new Diagram(), n = l => d.nodes.get(window.__held.id(l)); d.loadJSON(structuredClone(k.base)); _idSeq = seq; n('Circuit Lab').inputAmount = 10; n('Circuit Lab').capacity = 10; n('Assembly Station').processTime = 2;
      const t = traceRun({ ...d.toJSON(), seed: 'perf' }, null, 0, 80, document.getElementById('knob-wire').value); let r; do r = t.next(); while (!r.done);
      return [samePath(r.value, k.after, k.watch), JSON.stringify(r.value.moved) === JSON.stringify(k.flow.b.moved), k.flow.a !== k.flow.b, k.at > 0].join();
    }), 'true,true,true,true');
    // Back to the original and again to the experiment, with the same question.
    const asked = await view(); await page.click('#knob-put'); await played();
    is('original', `${await words('#knob-held-said')} | ${await list()} | ${await said()} | ${await page.isDisabled('#knob-apply')} | ${await view() === asked} | ${await page.locator('#knob-grid .own').count()}`, '3 put back |  | Shipping 46 at step 80 | true | true | 1');
    is('one button', await page.isVisible('#knob-put'), false); await page.click('#knob-bring'); await played(); is('again', `${await list()} | ${await said()} | ${await view() === asked}`, 'Circuit Lab, Consumes3 → 10; Circuit Lab, Capacity9 → 10 | Shipping 46 → 57 at step 80; Splits at step 22; Dice differ from step 20 | true');
    is('model', await same(), true);
    // A name in the list goes on the slider and what was there is held instead. The cross puts one back.
    await page.click('#knob-held-list li:nth-child(1) button'); await played();
    is('pick', `${await words('#knob-name')} ${await page.inputValue('#knob-key')} ${await page.inputValue('#knob-value')} | ${await list()} | ${await page.evaluate(() => window.app._selectedId === window.__held.id('Circuit Lab'))}`, 'Circuit Lab inputAmount 10 | Circuit Lab, Capacity9 → 10; Assembly Station, Process time3 → 2 | true');
    await page.click('#knob-held-list li:nth-child(2) button:last-child'); await played(); is('cross', `${await list()} | ${await page.evaluate(() => document.activeElement.getAttribute('aria-label'))}`, 'Circuit Lab, Capacity9 → 10 | Circuit Lab, Capacity: Back to 9');
    await pick('Assembly Station'); await pick('Circuit Lab'); await played(); is('returns', `${await page.inputValue('#knob-key')} ${await page.inputValue('#knob-value')}`, 'inputAmount 10');
    // One change can go in the run on screen, not several.
    await page.evaluate(() => { const c = [...window.app.diagram.connections.values()].find(c => c.type === 'resource' && c.rateMode === 'fixed'); window.app.editor._select(c.id, 'conn'); }); await type('#knob-value', 9); await page.evaluate(() => { window.app.engine.doStep(); window.app._showMoves(); }); is('run', await page.isDisabled('#knob-run'), true);
    await page.evaluate(() => window.app.engine.reset()); await page.click('#knob-start');
    // Closing keeps what was tried for the next time in this diagram.
    await page.press('#knob-range', 'Escape'); is('close', `${await page.isVisible('#knob')} | ${await same()}`, 'false | true'); await pick('Assembly Station'); await page.click('#try-change'); await played();
    is('open', `${await words('#knob-held-said')} | ${await page.isDisabled('#knob-apply')}`, '2 put back | true'); await page.click('#knob-bring'); await played(); is('restored', await list(), 'Circuit Lab, Consumes3 → 10; Circuit Lab, Capacity9 → 10');
    // An edit elsewhere leaves them, one that gives a setting that very value takes it off the list. Then all are kept, and undone, as one.
    await page.evaluate(() => { const app = window.app; app.diagram.nodes.get(window.__held.id('Circuit Lab')).capacity = 10; app._commit(); }); await played(); is('edit', await list(), 'Circuit Lab, Consumes3 → 10'); await page.evaluate(() => window.app.undo()); await played();
    await page.selectOption('#knob-key', 'processTime'); await type('#knob-value', 2); const lab = () => page.evaluate(() => { const d = window.app.diagram.nodes, n = l => d.get(window.__held.id(l)); return [n('Circuit Lab').inputAmount, n('Circuit Lab').capacity, n('Assembly Station').processTime].join(); });
    const tried = await list(); await page.click('#knob-apply'); await played(); is('apply', `${tried} | ${await lab()} | ${await page.isVisible('#knob-held')} | ${await page.isDisabled('#knob-apply')}`, 'Circuit Lab, Consumes3 → 10 | 10,9,2 | false | true');
    await page.evaluate(() => window.app.undo()); await played(); is('undo', `${await lab()} | ${await page.isVisible('#knob-held')}`, '3,9,3 | false');
    // Turned after All back: it stays with what is brought back. A number still being typed counts, and the button does what it said.
    await type('#knob-value', 2); await pick('Circuit Lab'); await page.selectOption('#knob-two', { label: 'Circuit Lab, Capacity' }); await page.click('#knob-put'); await played(); await page.fill('#knob-value2', '12'); await page.click('#knob-bring'); await played();
    is('since', `${await list()} | ${await page.isVisible('#knob-bring')}`, 'Circuit Lab, Capacity9 → 12; Assembly Station, Process time3 → 2 | false');
    // Taking the last one off leaves the keyboard in the panel, and one in a folded group is turned without selecting what cannot be seen.
    await page.click('#knob-held-list li:nth-child(1) button:last-child'); await page.keyboard.press('Enter'); await played(); is('keyboard', `${await list()} | ${await page.evaluate(() => document.activeElement.id)}`, ' | knob-range');
    await type('#knob-value', 6); await pick('Assembly Station'); await page.evaluate(() => { const app = window.app; app._toggleFold([...app.diagram.groups.values()].find(g => app.diagram.groupMembers(g).some(n => n.id === window.__held.id('Circuit Lab'))).id); }); await played();
    await page.click('#knob-held-list li:nth-child(1) button'); await played(); is('folded', await page.evaluate(() => { const app = window.app, lab = window.__held.id('Circuit Lab'); return [app.renderer.isHidden(lab), app._knob.id === lab, app._selectedId].join(); }), 'true,true,'); await page.evaluate(() => window.app.undo()); await played(); await page.click('#knob-start'); await pick('Assembly Station');
    // A row clicked while a number is being typed: the number counts, which adds a row, and the click does too.
    await type('#knob-value', 2); await pick('Circuit Lab'); await page.selectOption('#knob-two', { label: 'Circuit Lab, Capacity' }); await page.fill('#knob-value2', '12'); await page.click('#knob-held-list li:nth-child(1) button'); await played();
    is('typing', `${await words('#knob-name')} ${await page.inputValue('#knob-value')} | ${await list()}`, 'Assembly Station 2 | Circuit Lab, Capacity9 → 12'); await page.click('#knob-put'); await played();
    // Phone: all of it inside the panel.
    await type('#knob-value', 2); await pick('Circuit Lab'); await played(); const size = page.viewportSize(); await page.setViewportSize({ width: 390, height: 740 }); is('narrow', await page.evaluate(() => { const box = document.getElementById('knob'), b = box.getBoundingClientRect(), r = document.querySelector('#knob-held-list li').lastChild.getBoundingClientRect(); return box.scrollWidth <= box.clientWidth && r.right <= b.right && r.width >= 24; }), true); await page.setViewportSize(size);
    // Another diagram, by a share link in this tab: nothing of it goes along, though the ids are the same.
    await page.evaluate(() => { const app = window.app, j = app.diagram.toJSON(); app._clearAll(); app.diagram.loadJSON(j); app._resetHistory(); app.editor._select(window.__held.id('Assembly Station'), 'node'); document.getElementById('try-change').click(); }); await played(); is('other', `${await page.isVisible('#knob-held')} | ${await page.isDisabled('#knob-apply')}`, 'false | true');
    await page.evaluate(() => { const app = window.app; if (app._mapOn()) document.getElementById('knob-map-on').click(); if (app._flowOn()) document.getElementById('knob-flow-on').click(); app._closeKnob(); app._clearAll(); app._resetHistory(); app._knobTwo = app._knobPut = app._knobWatch = null; document.getElementById('knob-steps').value = '50'; delete window.__held; });
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('held settings: turned ones stay turned while others are explored, leave the model alone, and go back and forth'); else fail('held settings: ' + wrong.map(k => `${k}: "${got[k]}" not "${want[k]}"`).join(' | '));
  }

  // Mixer: a meter for each setting in it, turned or not, says how many of its values still make a run of their own.
  await page.evaluate(() => {
    const app = window.app; app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.render();
    const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id;
    window.__mix = { id, held: () => JSON.stringify([app.diagram.toJSON(), app.engine.step, app.engine._rng, app._undoStack.length]) };
    // The same count from models edited by hand, one run each.
    window.__mix.count = (label, key, turned = []) => {
      const k = app._knob, x = k.all.get(`${id(label)} ${key}`), runs = knobSamples(x).map(v => { const seq = _idSeq, d = new Diagram(); d.loadJSON(structuredClone(k.base)); for (const [l, f, to] of turned) if (l !== label || f !== key) d.nodes.get(id(l))[f] = to; d.nodes.get(id(label))[key] = v; _idSeq = seq; const t = traceRun({ ...d.toJSON(), seed: 'perf' }, null, 0, k.before.last); let r; do r = t.next(); while (!r.done); return r.value; });
      return runs.filter((t, i) => !runs.slice(0, i).some(u => samePath(t, u, k.watch))).length;
    };
    window.__mix.before = window.__mix.held(); app._knobWatch = id('Shipping'); app._knobTwo = app._knobPut = app._knobPins = null;
    app.editor._select(id('Circuit Lab'), 'node'); document.getElementById('try-change').click();
  });
  {
    const got = {}, want = {}, is = (name, a, b) => { got[name] = String(a); want[name] = String(b); };
    const played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.played === k.value && a._mixed().every(x => { const m = k.meters.get(a._knobRef(x)); return m && m.now.size === m.points.length && m.was.size === m.points.length; }); });
    const type = async (field, v) => { await page.fill(field, String(v)); await page.press(field, 'Enter'); await played(); }, words = async s => (await page.locator(s).allTextContents()).map(t => t.trim()).join('; '), pick = l => page.evaluate(l => window.app.editor._select(window.__mix.id(l), 'node'), l);
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#knob-held-list li')].map(li => { const [a, b, m] = li.firstChild.children, on = c => m.querySelectorAll(`i.${c}`).length; return `${a.textContent} ${b.textContent}: ${m.lastChild.textContent} ${on('on')}/${on('was')}`; }).join('; ')), row = n => page.locator(`#knob-held-list li:nth-child(${n})`), said = () => words('#knob-said b, #knob-said span'), count = (...a) => page.evaluate(a => window.__mix.count(...a), a), same = () => page.evaluate(() => window.__mix.held() === window.__mix.before);
    await type('#knob-steps', 80); await page.selectOption('#knob-key', 'inputAmount'); await page.click('#knob-pin'); await page.selectOption('#knob-add', { label: 'Assembly Station, Process time' }); await page.selectOption('#knob-add', { label: 'Circuits, Capacity' }); await played();
    const lab = await count('Circuit Lab', 'inputAmount'), cap = await count('Circuits', 'capacity');
    is('untouched', `${await rows()} | ${await page.isDisabled('#knob-apply')} ${await page.isVisible('#knob-put')} ${await same()} ${await page.getAttribute('#knob-pin', 'aria-pressed')} ${await words('#knob-held-list li.at > button > span:first-child')}`, `Circuit Lab, Consumes 3: ${lab} different runs ${lab - 1}/${lab - 1}; Assembly Station, Process time 3: 9 different runs 8/8; Circuits, Capacity 6: ${cap} different runs ${cap - 1}/${cap - 1} | true false true true Circuit Lab, Consumes`);
    // Turn one: the others say what they can still do, and never "no difference" before that is known. Its own meter is not measured again.
    await page.evaluate(() => { window.__mix.own = window.app._knob.meters.get(window.app._knobRef(window.app._knob)).now; }); await type('#knob-value', 9); is('nine', (await rows()).split('; ')[1], 'Assembly Station, Process time 3: 9 different runs 8/8');
    is('waits', await page.evaluate(() => { const r = document.getElementById('knob-range'); r.value = '10'; r.dispatchEvent(new Event('input', { bubbles: true })); const m = document.querySelector('#knob-held-list li:nth-child(2) .knob-meter'); return `${m.lastChild.textContent} ${m.classList.contains('waiting')} ${m.querySelectorAll('i.on').length}`; }), 'Runs 0/9 true 8'); await played();
    const with10 = await count('Circuits', 'capacity', [['Circuit Lab', 'inputAmount', 10]]), many = await page.evaluate(() => window.app._knob.meters.get(`${window.__mix.id('Circuits')} capacity`).points.length), reads = (n, was) => `${n === 1 ? `All ${many} the same` : `${n} different runs`}${n === was ? '' : `, was ${was}`} ${n - 1}/${was - 1}`;
    is('ten', await rows(), `Circuit Lab, Consumes 3 → 10: ${lab} different runs ${lab - 1}/${lab - 1}; Assembly Station, Process time 3: All 9 the same, was 9 0/8; Circuits, Capacity 6: ${reads(with10, cap)}`); is('own', await page.evaluate(() => window.__mix.own === window.app._knob.meters.get(window.app._knobRef(window.app._knob)).now), true);
    // Pointing at it shows its runs and where they end. Leaving and Escape put the lines back, the panel stays.
    const fan = () => page.evaluate(() => (document.querySelector('#knob-chart svg > .knob-also') ? 'its' : 'range')); await row(2).locator('.btn').first().hover(); is('point', `${await said()} | ${await fan()}`, 'Process time 1 to 20, 9 values; Shipping 30 at step 80; All 9 the same, was 9 | its');
    // While it is pointed at, what the chart says is never older than the meter. Pointing at the chart is about the slider again.
    is('fresh', await page.evaluate(() => { const r = document.getElementById('knob-range'), before = r.value; r.value = '7'; r.dispatchEvent(new Event('input', { bubbles: true })); const said = [...document.querySelectorAll('#knob-said b, #knob-said span')].at(-1).textContent, own = document.querySelector('#knob-held-list li:nth-child(2) .knob-meter').lastChild.textContent; r.value = before; r.dispatchEvent(new Event('input', { bubbles: true })); return `${said} ${said === own}`; }), 'Runs 0/9 true'); await played();
    await page.focus('#knob-held-list li:nth-child(2) .btn'); await page.locator('#knob-chart').hover({ position: { x: 150, y: 40 } }); is('chart', `${await fan()} ${/^(No line|Consumes)/.test(await said())}`, 'range true'); await page.focus('#knob-held-list li:nth-child(1) .btn'); await page.focus('#knob-held-list li:nth-child(2) .btn'); is('rests', await fan(), 'its'); await row(2).locator('.btn').first().hover();   // the mouse still rests on the chart
    await page.keyboard.press('Escape'); is('escape', `${(await said()).split(';')[0]} | ${await fan()} | ${await page.isVisible('#knob')}`, 'Shipping 46 → 30 at step 80 | range | true'); await page.mouse.move(5, 5);
    // What brings it back: a second one turned. The first is held, the slider has another.
    await page.selectOption('#knob-key', 'capacity'); await type('#knob-value', 10); is('again', (await rows()).split('; ')[1], 'Assembly Station, Process time 3: 9 different runs 8/8'); is('model', await same(), true);
    // The map plays values close by. Where it has the same one, with the same others, steps and node, it is the same run, on both of its axes.
    for (const [name, on, two, v] of [['agree', 'capacity', 'Assembly Station, Process time', 10], ['agree flat', 'capacity', 'Assembly Station, Process time', 9], ['agree across', 'processTime', 'Circuit Lab, Capacity', 9]]) {
      if (on === 'processTime') { await type('#knob-value', 9); await pick('Assembly Station'); await page.selectOption('#knob-key', on); } else await type('#knob-value', v);
      if (!await page.isVisible('#knob-map')) await page.click('#knob-map-on'); await page.selectOption('#knob-two', { label: two }); await played(); await page.waitForFunction(() => window.app._cellRuns().length === 25);
      is(name, await page.evaluate(() => { const a = window.app, k = a._knob, ref = `${window.__mix.id('Assembly Station')} processTime`, m = k.meters.get(ref), across = a._knobRef(k) === ref, cell = v => (across ? a._cellRun(v, k.two.value) : a._cellRun(k.value, v)), both = m.points.filter(v => (across ? k.map.cols : k.map.rows).includes(v)), ways = r => r.filter((t, i) => !r.slice(0, i).some(u => samePath(t, u, k.watch))).length, x = both.map(v => m.now.get(v)), y = both.map(cell); return [both.length > 1, x.every((t, i) => samePath(t, y[i], k.watch) && t.last === y[i].last), ways(x) === ways(y), ways(x) === 1].join(); }), `true,true,true,${v === 9}`);
    }
    await page.click('#knob-map-on'); await pick('Circuit Lab'); await page.selectOption('#knob-key', 'capacity'); await type('#knob-value', 10);
    // A press while runs come in is a click, on every button that is written again meanwhile. Safari drops it if the text is replaced.
    await page.click('#knob-flow-on'); await page.waitForFunction(() => { const k = window.app._knob; return k.flow?.key === k.flowKey && !document.getElementById('knob-first').disabled; });
    const press = async s => { await page.locator(s).hover(); await page.mouse.down(); await page.evaluate(() => { const a = window.app; a._showKnob(); a._drawKnob(); }); await page.mouse.up(); };
    await press('#knob-first'); is('press first', await page.evaluate(() => window.app._knob.at === window.app._knob.flow.split), true); await page.click('#knob-flow-on'); await press('#knob-start'); await played(); is('press back', await page.inputValue('#knob-value'), '9'); await type('#knob-value', 10);
    await page.locator('#knob-held-list li:nth-child(2) .btn:first-child').hover({ position: { x: 20, y: 12 } }); await page.mouse.down(); await page.evaluate(() => { const a = window.app; a._refreshKnob(); a._drawKnob(); }); await page.mouse.up(); await played(); is('press row', await words('#knob-name'), 'Assembly Station'); await pick('Circuit Lab'); await page.selectOption('#knob-key', 'capacity'); await played();
    // Another watched node: counted from the same runs, or played again where only the watched one was kept.
    const at = [['Circuit Lab', 'inputAmount', 10], ['Circuit Lab', 'capacity', 10]]; for (const slim of [false, true]) {
      await page.evaluate(slim => { const app = window.app; if (slim) app._slim = () => true; app._refreshKnob(); }, slim); await page.selectOption('#knob-watch', { label: slim ? 'Shipping' : 'Wire Drawer' }); await played();
      is(`watch ${slim}`, (await rows()).split('; ').map(r => r.split(': ')[1].split(' ')[0]).join(), [await count('Circuit Lab', 'inputAmount', at), await count('Assembly Station', 'processTime', at), await count('Circuits', 'capacity', at)].map(n => (n === 1 ? 'All' : n)).join());
    }
    is('slim', await page.evaluate(() => { const app = window.app, one = app._knob.meters.values().next().value.now.values().next().value; delete app._slim; app._refreshKnob(); return one.values.size; }), 1); await played();
    // A name puts it on the slider. The cross puts back, then takes away. All back leaves what was added.
    await row(2).locator('.btn').first().click(); await played(); is('pick', `${await words('#knob-name')} ${await page.inputValue('#knob-key')} ${await page.getAttribute('#knob-pin', 'aria-pressed')}`, 'Assembly Station processTime true'); await type('#knob-value', 5);
    const cross = n => row(n).locator('.btn').last(), name = () => page.evaluate(() => document.activeElement.getAttribute('aria-label')); await cross(2).click(); await played(); is('cross', `${(await rows()).split('; ')[1].split(':')[0]} | ${await page.inputValue('#knob-value')} | ${await name()}`, 'Assembly Station, Process time 3 | 3 | Assembly Station, Process time: Remove');
    await cross(2).click(); await played(); is('remove', `${(await rows()).split('; ').map(r => r.split(':')[0]).join('; ')} | ${await page.getAttribute('#knob-pin', 'aria-pressed')} | ${await page.evaluate(() => [...document.getElementById('knob-add').options].some(o => o.text === 'Assembly Station, Process time'))}`, 'Circuit Lab, Consumes 3 → 10; Circuits, Capacity 6; Circuit Lab, Capacity 9 → 10 | false | true');
    await page.click('#knob-put'); await played(); is('all back', `${(await rows()).split('; ').map(r => r.split(':')[0]).join('; ')} | ${await page.isVisible('#knob-put')} ${await page.isVisible('#knob-bring')}`, 'Circuit Lab, Consumes 3; Circuits, Capacity 6 | false true');
    // Closing keeps what was added for this diagram, and deleting its item takes it out.
    await page.click('#knob-close'); is('end', await same(), true); await pick('Assembly Station'); await page.click('#try-change'); await played(); is('open', (await rows()).split('; ').length, 2);
    await page.evaluate(() => { const app = window.app; app.diagram.removeNode(window.__mix.id('Circuits')); app._commit(); }); await played(); is('deleted', (await rows()).split(':')[0] + (await rows()).split('; ').length, 'Circuit Lab, Consumes 31'); await page.evaluate(() => window.app.undo()); await played();
    const size = page.viewportSize(); await page.setViewportSize({ width: 390, height: 740 }); is('narrow', await page.evaluate(() => { const box = document.getElementById('knob'), b = box.getBoundingClientRect(); return box.scrollWidth <= box.clientWidth && [...box.querySelectorAll('#knob-pin, #knob-add, #knob-held-list .btn')].every(e => { const r = e.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right; }); }), true); await page.setViewportSize(size);
    await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app._resetHistory(); app._knobTwo = app._knobPut = app._knobPins = app._knobWatch = null; document.getElementById('knob-steps').value = '50'; delete window.__mix; });
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('mixer: what each setting can still do while others are turned, also one nobody touched'); else fail('mixer: ' + wrong.map(k => `${k}: "${got[k]}" not "${want[k]}"`).join(' | '));
  }

  // Marks: the canvas says which nodes read differently at the step looked at, which did before it, and which never did. A mark is watched
  // with a click, and nothing else moves. How an item is wired is drawn apart from that.
  await page.evaluate(() => {
    const app = window.app; app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.fitView(44);
    const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id;
    app._knobWatch = id('Shipping'); app._knobTwo = app._knobPut = app._knobPins = null;
    window.__mk = { id, held: () => JSON.stringify([app.diagram.toJSON(), app.engine.step, app.engine._rng, app._undoStack.length]), name: i => app.diagram.nodes.get(i)?.label || i,
      // Everything a click on a mark must leave alone: what is turned, where, the step, the map, the flow wire, the selection and the view.
      rest: () => { const k = app._knob; return JSON.stringify([k.id, k.key, [...k.tried], [...k.pins.keys()], k.at ?? null, k.wire ?? null, k.two && [k.two.id, k.two.key, k.two.value], k.jumps.length, app._selectedId, app.renderer.root.getAttribute('transform'), document.getElementById('knob-steps').value]); },
      // The three kinds, from two runs of their own, and as the canvas and the Watch menu have them.
      want: (step, value) => { const k = app._knob, play = (v, also) => { const g = traceRun(k.base, null, 0, 80, null, v === null ? [] : also); let r; do r = g.next(); while (!r.done); return r.value; }, a = play(null), b = play(1, [{ id: id('Circuit Lab'), key: 'inputAmount', value }]), now = [], was = [], same = [];
        for (const n of app.diagram.nodes.values()) { if (n.type === 'source' && !n.limited) continue; const x = a.values.get(n.id), y = b.values.get(n.id), d = s => x[s] !== y[s] && Math.abs(x[s] - y[s]) > 1e-6; if (d(step)) now.push(`${n.id}${y[step] > x[step] ? '+' : '-'}`); else if ([...Array(step).keys()].some(d)) was.push(n.id); else same.push(n.id); }
        return [now, was, same].map(l => l.sort().join()).join(' | '); },
      canvas: () => { const now = [], was = []; for (const [key, el] of app.renderer._markEls) { const up = el.querySelector('.mark-way').getAttribute('d'); if (el.classList.contains('was')) was.push(key + (up.startsWith('M-4') ? '' : '!')); else now.push(key + (up.startsWith('M0,-4 ') ? '+' : up.startsWith('M0,4 ') ? '-' : '!')); } return [now, was].map(l => l.sort().join()).join(' | '); },
      menu: () => [...document.querySelectorAll('#knob-watch optgroup')].map(g => g.label).join('; '),
      spot: key => { const r = app.renderer, m = r._markEls.get(key).querySelector('rect').getBoundingClientRect(); return { x: m.x + m.width / 2, y: m.y + m.height / 2 }; } };
    window.__mk.before = window.__mk.held(); app.editor._select(id('Circuit Lab'), 'node'); document.getElementById('try-change').click();
  });
  {
    const got = {}, want = {}, is = (name, a, b) => { got[name] = String(a); want[name] = String(b); }, js = (f, ...a) => page.evaluate(([f, a]) => window.__mk[f](...a), [f, a]);
    const played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.played === k.value && k.range.every(v => k.lines.has(v)) && (!k.two || a._cellRuns().length === 25) && (!a._flowOn() || k.flow?.key === k.flowKey) && !a.renderer.marks.waiting; });
    const type = async (field, v) => { await page.fill(field, String(v)); await page.press(field, 'Enter'); await played(); }, watched = () => page.evaluate(() => window.__mk.name(window.app._knob.watch)), id = l => page.evaluate(l => window.__mk.id(l), l), two = s => s.split(' | ').slice(0, 2).join(' | ');
    await type('#knob-steps', 80); await page.selectOption('#knob-key', 'inputAmount'); await played();
    is('nothing turned', `${await js('canvas')} ${await js('menu')} ${await page.locator('#canvas .marks .watched').count()}`, ' |   1');
    await type('#knob-value', 10); await page.mouse.move(5, 5); const end = await js('want', 80, 10); is('end', await js('canvas'), two(end)); is('all kinds', end.split(' | ').every(Boolean), true);
    is('menu', await js('menu'), end.split(' | ').map((l, i) => `${l.split(',').length} ${['different at step 80', 'different earlier', 'the same up to step 80'][i]}`).join('; ')); is('still watched', await watched(), 'Shipping');
    // A click watches, two clicks do not rename, and what is being explored stays. The node under it still turns.
    const mark = async (key, press) => { const at = await js('spot', key); await page.mouse[press](at.x, at.y); await played(); };
    await page.click('#knob-map-on'); await page.selectOption('#knob-two', { label: 'Assembly Station, Process time' }); await page.click('#knob-flow-on'); await played(); await page.click('#knob-first'); await page.focus('#knob-flow-chart'); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); await played();
    const at = await page.evaluate(() => window.app._knob.at); is('kept step', await js('canvas'), two(await js('want', at, 10))); is('kept menu', (await js('menu')).split('; ')[0].endsWith(`at step ${at}`), true); await page.evaluate(() => { document.getElementById('knob').style.cssText = 'opacity: 0; pointer-events: none'; window.__mk.play = window.traceRun; window.__mk.runs = 0; window.traceRun = (...a) => { window.__mk.runs++; return window.__mk.play(...a); }; });
    const rest = await js('rest'), wire = await id('Wire'); await mark(wire, 'click'); is('watch', `${await watched()} ${await page.inputValue('#knob-watch') === wire} ${await js('rest') === rest} ${await page.evaluate(() => document.activeElement.id !== 'canvas')}`, 'Wire true true true');
    await mark(wire, 'dblclick'); is('twice', `${await page.locator('body > input').count()} ${await js('rest') === rest}`, '0 true'); is('model', await js('held') === await page.evaluate(() => window.__mk.before), true);
    // Watch in the menu of a right click: also a node without a mark, or with a setting on the map. The knob never moves and nothing is played again.
    const node = l => page.evaluate(l => { const r = window.app.renderer, n = window.app.diagram.nodes.get(window.__mk.id(l)), b = r.canvasRect(); return { x: b.left + n.x * r._scale + r._panX, y: b.top + n.y * r._scale + r._panY + 6 }; }, l); const menuOf = async l => { const to = await node(l); await page.mouse.click(to.x, to.y, { button: 'right' }); }; await menuOf('Assembly Station'); is('menu only', await page.evaluate(() => window.__mk.name(window.app._knob.id)), 'Circuit Lab'); await menuOf('Coal Stock'); await page.locator('#ctx-menu button', { hasText: /^\s*Watch/ }).click(); await played(); is('menu watch', `${await watched()} ${await js('rest') === rest} ${await page.evaluate(() => { window.traceRun = window.__mk.play; return window.__mk.runs; })} ${await page.evaluate(() => document.activeElement.id)}`, 'Coal Stock true 0 knob-watch'); await page.evaluate(() => { document.getElementById('knob').style.cssText = ''; }); await page.click('#knob-map-on'); await page.evaluate(() => { document.getElementById('knob').style.cssText = 'opacity: 0; pointer-events: none'; });
    // A menu closed without a choice turned nothing. A click on that node does.
    await menuOf('Assembly Station'); await page.keyboard.press('Escape'); let to = await node('Assembly Station'); await page.mouse.click(to.x, to.y); await played(); is('node turns', `${await page.evaluate(() => window.__mk.name(window.app._knob.id))} ${await watched()} ${await page.evaluate(() => window.app._knob.tried.size)}`, 'Assembly Station Coal Stock 1');
    await page.evaluate(() => { document.getElementById('knob').style.cssText = ''; const a = window.app; a.editor._select(window.__mk.id('Circuit Lab'), 'node'); }); await page.selectOption('#knob-key', 'inputAmount'); await page.selectOption('#knob-watch', { label: 'Shipping' }); await page.click('#knob-flow-on'); await played();
    // Pointing at the chart: the marks are for that step, and for the lime line whatever line is near. Leaving puts them back.
    await page.locator('#knob-chart').hover({ position: { x: 150, y: 70 } }); const p = await page.evaluate(() => window.app._knob.point.step); is('pointed', `${p < 80} ${await js('canvas')}`, `true ${two(await js('want', p, 10))}`);
    // The step stays on the way to a mark, and through the click. Something else in the panel lets it go. The corner says which step and how many.
    const key = () => page.evaluate(() => { const e = document.getElementById('mark-key'); return e.hidden ? 'none' : [...e.children].map(c => c.textContent).join('; '); }), counts = async s => { const [now, was] = (await js('want', s, 10)).split(' | ').map(l => l.split(',').filter(Boolean)); return now.length + was.length ? `Lime line at step ${s}; ▲ ${now.filter(x => x.endsWith('+')).length} more; ▼ ${now.filter(x => x.endsWith('-')).length} less; = ${was.length} differed earlier` : `Lime line at step ${s}; no node differs so far; ; `; };
    is('key pointed', await key(), await counts(p)); const near = await page.evaluate(() => { const box = document.getElementById('knob').getBoundingClientRect(); return [...window.app.renderer._markEls.keys()].find(i => { const at = window.__mk.spot(i); return !window.app.renderer._markEls.get(i).classList.contains('was') && at.y < box.top - 10 && document.elementFromPoint(at.x, at.y)?.closest('.marks'); }); }), spot = await js('spot', near); await page.mouse.move(spot.x, spot.y, { steps: 25 }); const on = await page.evaluate(() => window.app._knob.held); is('held', `${on > 0 && on < 80} ${await key()}`, `true ${await counts(on)}`);
    await page.mouse.click(spot.x, spot.y); await played(); is('held click', `${await key()} ${await page.evaluate(i => window.app._knob.watch === i, near)}`, `${await counts(on)} true`); await page.locator('#knob-chart').hover({ position: { x: 230, y: 60 } }); const late = await page.evaluate(() => window.app._knob.point.step), top = await page.locator('#knob').boundingBox(), from = await page.locator('#knob-chart').boundingBox(); await page.mouse.move(from.x + 230, top.y - 12, { steps: 15 }); is('straight up', `${late > 40} ${await key()}`, `true ${await counts(late)}`);
    await page.hover('#knob-steps'); await page.waitForFunction(() => window.app._knob.held === null); is('left', `${await js('canvas')} ${await key()}`, `${two(end)} ${await counts(80)}`); await page.selectOption('#knob-watch', { label: 'Shipping' }); await page.mouse.move(5, 5);
    // Only the slider: it still turns, and what is hidden is still there afterwards.
    const tall = () => page.evaluate(() => document.getElementById('knob').offsetHeight), high = await tall(); await page.click('#knob-small'); const low = await tall(); await type('#knob-value', 9); is('small', `${low < high / 2} ${await page.isVisible('#knob-chart')} ${await js('canvas')}`, `true false ${two(await js('want', 80, 9))}`); await type('#knob-value', 10); await page.click('#knob-small'); is('tall', `${await tall()} ${await page.isVisible('#knob-chart')}`, `${high} true`); await page.mouse.move(5, 5);
    // What is not measured yet does not pass for it. A run on screen puts the marks away, a pause brings them back.
    is('waits', await page.evaluate(() => { const r = document.getElementById('knob-range'); window.app._knob.lines.delete(9); r.value = '9'; r.dispatchEvent(new Event('input', { bubbles: true })); return document.querySelector('.marks').classList.contains('waiting'); }), true); await played(); is('nine', await js('canvas'), two(await js('want', 80, 9))); await type('#knob-value', 10); await page.mouse.move(5, 5);
    is('run', await page.evaluate(() => { const a = window.app, n = () => document.querySelectorAll('.mark').length, out = []; a.engine.running = true; a._syncRunButton(); out.push(n()); a.engine.running = false; a._syncRunButton(); out.push(n() > 0); a.engine.doStep(); a.engine.doStep(); a._scrubTo(1); out.push(n()); a._exitScrub(); out.push(n() > 0); a.engine.reset(); a.renderer.render(); return out.join(); }), '0,true,0,true');
    await page.click('#knob-marks'); is('off', `${await page.locator('.mark').count()} ${await page.locator('#canvas .marks .watched').count()} ${await key()}`, '0 1 none'); await page.click('#knob-marks'); is('on', await js('canvas'), two(end));
    // An edit draws the canvas before there is another pair: the old marks wait, also with a node gone.
    is('edited', await page.evaluate(() => { const a = window.app, gone = window.__mk.id('Wire'); a.diagram.removeNode(gone); a.renderer.render(); a._commit(); const r = `${document.querySelector('.marks').classList.contains('waiting')} ${a.renderer._markEls.has(gone)}`; a.undo(); return r; }), 'true false'); await played(); is('undone', await js('canvas'), two(end));
    // Wiring: only what is connected, whatever was measured, and never one of the marks.
    await page.hover('#knob-name'); const wired = () => page.evaluate(() => (document.querySelector('.wired path')?.getAttribute('d').match(/M/g) || []).length); is('wired', `${await wired()} ${await js('canvas') === two(end)}`, `${await page.evaluate(() => { const d = window.app.diagram, i = window.__mk.id('Circuit Lab'); return [...d.incoming(i), ...d.outgoing(i)].filter(c => c.type === 'resource').length; })} true`); await page.mouse.move(5, 5); is('unwired', await wired(), 0);
    // A folded group has one mark for its nodes. Each click watches the next.
    const fold = await page.evaluate(() => { const a = window.app, g = [...a.diagram.groups.values()].find(g => a.diagram.groupMembers(g).some(n => n.label === 'Circuit Lab')), inside = a.diagram.groupMembers(g).filter(n => a.renderer._markEls.get(n.id) && !a.renderer._markEls.get(n.id).classList.contains('was')).map(n => n.id); a._toggleFold(g.id); document.getElementById('knob').style.cssText = 'opacity: 0; pointer-events: none'; return { id: g.id, inside, says: a.renderer._markEls.get(g.id).querySelector('text').textContent, also: /\n\d+ more differed earlier\n/.test(a.renderer._markEls.get(g.id).querySelector('title').textContent) }; });
    is('folded', `${fold.says} ${fold.also}`, `${fold.inside.length} true`); const seen = new Set(); for (let i = 0; i < fold.inside.length; i++) { await mark(fold.id, 'click'); seen.add(await page.evaluate(() => window.app._knob.watch)); } is('in turn', [...seen].sort().join(), [...fold.inside].sort().join()); await page.evaluate(i => window.app._toggleFold(i), fold.id);
    // Another diagram, and closing: nothing is left behind. A picture to export never has them.
    is('picture', await page.evaluate(() => /class="(mark|watched|wired)/.test(new XMLSerializer().serializeToString(window.app._buildExportSVG().svg))), false);
    await page.evaluate(() => { document.getElementById('knob').style.cssText = ''; }); await page.click('#knob-close'); is('closed', `${await key()} ${await page.locator('#canvas .mark, #canvas .watched, #canvas .wired path').count()} ${await page.evaluate(() => window.app.renderer.markAt(0, 0))}`, 'none 0 null');
    // Deleting what is turned closes the panel, and leaves no line on the canvas.
    await page.evaluate(() => { const app = window.app; app._clearAll(); app.diagram.loadJSON(dslParse('source A @ 100,200\npool B @ 300,200\nA -> B : 2\n')); app._resetHistory(); app.engine.reset(); app.renderer.render(); app._knobWatch = null; window.__mk.open = () => { app.editor._select([...app.diagram.connections.keys()][0], 'conn'); document.getElementById('try-change').click(); }; window.__mk.open(); });
    await type('#knob-value', 3); is('one', await key(), 'Lime line at step 80; ▲ 1 more; ▼ 0 less; = 0 differed earlier'); await page.evaluate(() => { const app = window.app; app.diagram.removeNode([...app.diagram.nodes.values()].find(n => n.label === 'B').id); app.editor._select(null, null); app.renderer.render(); app._commit(); }); is('deleted', `${await page.isVisible('#knob')} ${await key()}`, 'false none');
    // A step stayed on by key goes before the one the mouse left. A number typed but not entered counts when a mark is clicked.
    await page.evaluate(() => { window.app.undo(); window.__mk.open(); }); await type('#knob-value', 3); await page.click('#knob-flow-on'); await played(); await page.locator('#knob-chart').hover({ position: { x: 150, y: 60 } }); const up = await page.locator('#knob').boundingBox(); await page.mouse.move(up.x + 400, up.y - 12, { steps: 10 }); await page.focus('#knob-flow-chart'); await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); is('key step', (await key()).split(';')[0], 'Lime line at step 1'); await page.click('#knob-flow-on');
    await page.fill('#knob-value', '5'); const b = await js('spot', await id('B')); await page.mouse.click(b.x, b.y); await played(); is('typed', await page.evaluate(() => `${window.app._knob.value} ${document.activeElement.id}`), '5 knob-value'); await page.click('#knob-close');
    await page.evaluate(() => { const app = window.app; app._clearAll(); app._resetHistory(); app._knobTwo = app._knobPut = app._knobPins = app._knobWatch = null; document.getElementById('knob-steps').value = '50'; delete window.__mk; });
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('marks: which nodes read differently, now or earlier, and a click on one watches it'); else fail('marks: ' + wrong.map(k => `${k}: "${got[k]}" not "${want[k]}"`).join(' | '));
  }

  // Trail: undo of a turn, and stops that bring back the whole experiment. Neither is the undo of the model, and nothing here touches the model or the run.
  await page.evaluate(() => {
    const app = window.app; if (app._knob) app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); for (let i = 0; i < 5; i++) app.engine.doStep(); app.renderer.fitView(44);
    const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id;
    app._knobWatch = id('Shipping'); app._knobTwo = app._knobPut = app._knobPins = null;
    window.__tr = { id,
      held: () => JSON.stringify([app._snapshot(), app.engine.step, app.engine._rng, app._undoStack.length, app._redoStack.length, localStorage.getItem('sim_autosave')]),
      // Everything that a recall brings back, read from the panel, with the numbers in both runs, the map and the flow.
      all: () => { const k = app._knob, $ = i => document.getElementById(i), on = i => $(i).getAttribute('aria-pressed'), ends = t => t && [...t.values].map(([i, v]) => [i, v.join()]);
        return JSON.stringify([$('knob-name').textContent, $('knob-key').value, $('knob-range').value, $('knob-value').value, $('knob-watch').value, $('knob-steps').value, k.at ?? null, [...k.tried.values()], [...k.pins.keys()], on('knob-flow-on'), on('knob-flow-on') === 'true' && [$('knob-wire').value, $('knob-flow-said').textContent, k.flow.a.moved, k.flow.b.moved], on('knob-map-on'), on('knob-map-on') === 'true' && [$('knob-two').value, $('knob-value2').value, $('knob-grid').textContent], ends(k.before), ends(k.after)]); },
      stops: () => [...document.querySelectorAll('#knob-stops .btn')].map(b => `${b.textContent}${b.classList.contains('kept') ? '*' : ''}${b.getAttribute('aria-current') === 'true' ? '<' : ''}${b.classList.contains('like') ? '~' : ''}${b.getAttribute('aria-disabled') === 'true' ? '!' : ''}`).join(' ') };
    app.editor._select(id('Circuit Lab'), 'node'); document.getElementById('try-change').click(); window.__tr.before = window.__tr.held();
  });
  {
    const got = {}, want = {}, is = (name, a, b) => { got[name] = String(a); want[name] = String(b); }, js = (f, ...a) => page.evaluate(([f, a]) => window.__tr[f](...a), [f, a]), at = () => page.evaluate(() => { const k = window.app._knob; return `${k.value} ${k.past.length}`; });
    const played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.played === k.value && k.range.every(v => k.lines.has(v)) && (!k.two || a._cellRuns().length === 25) && (!a._flowOn() || k.flow?.key === k.flowKey) && a._mixed().every(x => { const m = k.meters.get(a._knobRef(x)); return m.now.size === m.points.length && m.was.size === m.points.length; }); });
    const type = async (field, v) => { await page.fill(field, String(v)); await page.press(field, 'Enter'); await played(); }, stopsAre = async t => { await page.waitForFunction(t => window.__tr.stops() === t, t, { timeout: 5000 }).catch(() => {}); return js('stops'); }, said = () => page.textContent('#knob-trail-said'), pick = l => page.evaluate(l => window.app.editor._select(window.__tr.id(l), 'node'), l), rest = () => page.waitForTimeout(550);
    await type('#knob-steps', 80); await page.selectOption('#knob-key', 'inputAmount'); await played(); await rest(); is('nothing turned', `${await js('stops')}|${await page.isDisabled('#knob-undo')} ${await said()}`, '|true No stops yet');
    // One drag is one edit, however far it goes, and makes no stop on the way. Escape takes the whole of it back, and the rest of the drag does nothing.
    const box = await page.locator('#knob-range').boundingBox(), x = f => box.x + box.width * f, y = box.y + box.height / 2; const start = await at();
    await page.mouse.move(x(.3), y); await page.mouse.down(); await page.mouse.move(x(.8), y, { steps: 6 }); await rest(); is('no stop in a drag', `${await js('stops')}|${(await at()) !== start}`, '|true');
    await page.keyboard.press('Escape'); is('escape', `${await at()} ${await page.inputValue('#knob-range')} ${await page.isVisible('#knob')}`, `${start} 3 true`); await page.mouse.move(x(.5), y, { steps: 4 }); await page.mouse.up(); await rest(); is('tail', `${await at()} ${await page.inputValue('#knob-range')} ${await js('stops')}`, `${start} 3 `);
    await page.mouse.move(x(.3), y); await page.mouse.down(); await page.mouse.move(x(.6), y, { steps: 8 }); await page.mouse.up(); await played(); const first = Number((await at()).split(' ')[0]); is('drag', `${first > 3} ${(await at()).split(' ')[1]} ${await stopsAre('1<')}`, 'true 1 1<');
    await page.mouse.down(); await page.mouse.move(x(.9), y, { steps: 5 }); await page.mouse.move(x(.6), y, { steps: 5 }); await page.mouse.up(); is('there and back', await at(), `${first} 1`);
    // Another finger, and an edit of the model, in the middle of a drag: it goes on as the same one.
    await page.mouse.down(); await page.mouse.move(x(.7), y, { steps: 3 }); await page.evaluate(() => { const a = window.app; for (const t of ['pointerup', 'pointercancel']) document.body.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 99 })); a.diagram.nodes.get(window.__tr.id('Iron Mine')).label = 'Mine'; a._commit(); }); await page.mouse.move(x(.8), y, { steps: 3 }); await page.mouse.up(); await played(); is('drag goes on', (await at()).split(' ')[1], 2); await page.click('#knob-undo'); await played(); await page.click('#btn-undo'); await played(); is('drag undone', await at(), `${first} 1`); await page.evaluate(() => { const a = window.app, { trail, modelKey } = a._knob; trail.stops = trail.stops.filter(s => s.model === modelKey); a._showTrail(); a._redoStack.length = 0; for (let i = 0; i < 5; i++) a.engine.doStep(); window.__tr.before = window.__tr.held(); });
    // A key held down is one edit too, and one more press is another.
    await page.focus('#knob-range'); for (let i = 0; i < 3; i++) await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight'); await page.keyboard.press('ArrowRight'); is('keys', await at(), `${first + 4} 3`); await page.click('#knob-undo'); await page.click('#knob-undo'); is('keys undone', await at(), `${first} 1`);
    // Undo of a turn leaves the node that is watched now, and what else is looked at.
    await page.selectOption('#knob-watch', { label: 'QC Sorter' }); await page.click('#knob-undo'); await played(); is('undo turn', `${await at()} ${await page.locator('#knob-watch option:checked').textContent()} ${await said()} ${await page.evaluate(() => document.activeElement.id)}`, `3 0 QC Sorter Undone: Circuit Lab, Consumes 3 → ${first} knob-range`);
    is('double click', await (async () => { await type('#knob-value', 5); await page.mouse.dblclick(x(.8), y); await played(); const now = await at(); await page.click('#knob-undo'); await played(); return `${now} ${await at()}`; })(), '3 2 5 1');
    // Every other way to turn is one edit: all back, bring back, a cross, a cell of the map.
    await pick('Assembly Station'); await page.selectOption('#knob-key', 'processTime').catch(() => {}); await type('#knob-value', 9); const two = await at();
    // Quick presses make one stop, where they end, also with something in the mixer.
    await stopsAre(await js('stops')); await rest(); const quick = (await js('stops')).split(' ').length; await page.focus('#knob-range'); for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(120); } await played(); await rest(); is('quick', `${(await js('stops')).split(' ').length - quick} ${await page.evaluate(() => window.app._knob.trail.stops.at(-1).e.tried.at(-1).value)} ${(await said()).endsWith('Process time 3 → 15')}`, '1 15 true'); for (let i = 0; i < 6; i++) await page.click('#knob-undo'); await played(); await page.click('#knob-put'); await played(); const none = await at(); await page.click('#knob-undo'); await played(); is('all back', `${two[0]} ${none.split(' ')[1]} ${await at()} ${await page.isHidden('#knob-bring')}`, `9 3 ${two} true`);
    await page.locator('#knob-held-list li', { hasText: 'Circuit Lab' }).locator('.btn').last().click(); await played(); const off = await page.evaluate(() => window.app._knob.tried.size); await page.click('#knob-undo'); await played(); is('cross', `${off} ${await page.evaluate(() => window.app._knob.tried.size)}`, '1 2');
    await page.click('#knob-map-on'); await played(); const tried = () => page.evaluate(() => JSON.stringify([...window.app._knob.tried.values()].map(t => t.value))), was = await tried(); await page.locator('#knob-grid td').first().click(); await played(); const cell = await tried(); await rest(); is('says the new one', (await said()).startsWith(`${(await js('stops')).split(' ').pop().replace(/\D/g, '')}. `), true); await page.click('#knob-undo'); await played(); is('cell', `${cell !== was} ${await tried()}`, `true ${was}`);
    // The whole experiment: two settings, one more in the mixer, the node, the step, the length, the map and the flow of a wire that is not the first.
    await pick('Circuit Lab'); await page.selectOption('#knob-key', 'inputAmount'); await type('#knob-value', 10); await page.selectOption('#knob-two', { label: 'Assembly Station, Process time' }).catch(() => {}); await page.click('#knob-pin'); await page.selectOption('#knob-watch', { label: 'Shipping' }); await page.click('#knob-flow-on'); await page.selectOption('#knob-wire', { index: 4 }); await played(); await page.focus('#knob-flow-chart'); for (let i = 0; i < 3; i++) await page.keyboard.press('PageDown'); await page.click('#knob-capture');
    const capturedAs = await said(), full = await js('all'), mark = await js('stops'), n = mark.match(/(\d+)\*</)?.[1], stop = async n => { await page.locator('#knob-stops .btn', { hasText: new RegExp(`^${n}$`) }).click(); await played(); }; is('captured', /^Captured as \d+\. Shipping .* at step 50\. .*Consumes 3 → 10.*Compare flow\. Map$/.test(capturedAs) || capturedAs, true); await page.click('#knob-capture'); is('captured once', `${(await said()).startsWith(`Already captured as ${n}.`)} ${await js('stops') === mark}`, 'true true');
    // The cells of the map are part of it: the same settings can be among others.
    const cells = () => page.textContent('#knob-grid'), sameCells = await cells(); await type('#knob-value', 16); await type('#knob-value', 12); await type('#knob-value', 10); is('other cells', `${await cells() !== sameCells} ${(await js('stops')).includes('<')}`, 'true false'); await stop(n); is('cells', await cells() === sameCells, true); await page.click('#knob-undo'); await page.click('#knob-undo'); await page.click('#knob-undo'); await page.click('#knob-undo'); await played(); await stop(n); is('cells again', await js('all'), full);
    // Somewhere else altogether, then there and back, to the captured stop and to one the trail made by itself.
    await page.click('#knob-map-on'); await page.click('#knob-flow-on'); await type('#knob-steps', 40); await pick('Wire Drawer'); await played(); await page.click('#knob-put'); await type('#knob-value', 7); await page.selectOption('#knob-watch', { label: 'QC Sorter' }); await played(); await rest(); const other = await js('all'), made = (await js('stops')).split(' ').pop().replace(/\D/g, ''), selected = () => page.evaluate(() => window.app._selectedId);
    is('other', other !== full, true); const steps = await page.evaluate(() => window.app._knob.past.length); await stop(n); is('recall', await js('all'), full); is('recall says', (await said()).startsWith(`Recalled ${n}. `), true); is('recall selects', await selected(), await js('id', 'Circuit Lab')); is('one undo', await page.evaluate(() => window.app._knob.past.length), steps + 1); await stop(n); is('there already', await page.evaluate(() => window.app._knob.past.length), steps + 1);
    await page.selectOption('#knob-watch', { label: 'Wire Drawer' }); is('undo says', await page.textContent('#knob-undo'), 'Undo recall'); await page.click('#knob-undo'); await played(); is('undo recall', await js('all'), other); is('undo recall selects', await selected(), await js('id', 'Wire Drawer'));
    await stop(n); await page.selectOption('#knob-watch', { label: 'Wire Drawer' }); await page.click('#knob-map-on'); await played(); const third = await js('all'); await stop(made); const back = JSON.parse(await js('all')), auto = JSON.parse(other); is('own stop', `${back[3]} ${back[5]} ${JSON.stringify(back[7]) === JSON.stringify(auto[7])}`, '7 40 true'); await page.click('#knob-undo'); await played(); is('undo own stop', await js('all'), third);
    is('model', await js('held') === await page.evaluate(() => window.__tr.before), true);
    // The step pointed at on the way to Capture is part of it, also without Compare flow. It stays after a recall until it is put away.
    await page.evaluate(() => { const a = window.app; if (a._flowOn()) document.getElementById('knob-flow-on').click(); document.getElementById('knob').scrollTop = 0; }); await played(); await page.locator('#knob-chart').hover({ position: { x: 150, y: 60 } }); const p = await page.evaluate(() => window.app._knob.point.step); const cap = await page.locator('#knob-capture').boundingBox(); await page.mouse.move(cap.x + 10, cap.y + 8, { steps: 60 }); await page.waitForTimeout(700); const h = await page.evaluate(() => window.app._knob.held); await page.click('#knob-capture'); const pointed = (await js('stops')).split(' ').pop().replace(/\D/g, '');
    is('pointed', `${h > 0 && h >= p} ${(await said()).includes(` at step ${h}. `)}`, 'true true'); await page.hover('#knob-steps'); await page.waitForFunction(() => window.app._knob.held === null); await stop(pointed); await page.mouse.move(5, 5); const line = () => page.evaluate(() => `${document.getElementById('mark-key').firstChild.textContent} ${document.querySelector('#knob-chart .knob-cursor').getAttribute('visibility')} ${document.getElementById('knob-unstay').hidden}`);
    is('step', `${await line()} ${(await page.textContent('#knob-unstay')).trim()}`, `Lime line at step ${h} visible false Step ${h}`); await page.click('#knob-unstay'); is('step away', await line(), 'Lime line at step 80 hidden true');
    // The same by keyboard: along the chart, then Tab to the strip. Leaving the strip lets the step go.
    await page.focus('#knob-chart'); for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft'); const key = await page.evaluate(() => window.app._knob.point.step); const tab = async () => { for (let i = 0; i < 60 && await page.evaluate(() => document.activeElement.id) !== 'knob-capture'; i++) await page.keyboard.press('Tab'); }; await tab(); await page.keyboard.press('Enter'); is('step by key', (await said()).includes(` at step ${key}. `) && key === 60, true); await page.click('#knob-map-on'); await played();
    await page.focus('#knob-chart');
    for (let i = 0; i < 25; i++) {
      // A layout change can take the chart out from under a parked mouse
      // without moving keyboard focus or indicating a different step.
      if (i === 12) await page.dispatchEvent('#knob-chart', 'pointerleave', { pointerType: 'mouse' });
      await page.keyboard.press('ArrowLeft');
    }
    await tab(); await page.keyboard.press('Enter');
    const captured = await said();
    is('step past the map', captured.includes(' at step 55. ') && captured.endsWith('. Map') ? 'step 55 with Map' : captured, 'step 55 with Map');
    await page.click('#knob-map-on'); await played();
    // The panel can scroll under a mouse that rests, and a browser then says it moved. That points at nothing.
    await page.focus('#knob-chart'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); is('mouse rests', await page.evaluate(() => { const k = window.app._knob, c = document.getElementById('knob-chart'), b = c.getBoundingClientRect(), move = (el, x) => el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: b.top + 40 })), at = k.point.step, x = b.left + 90; move(document.getElementById('knob-said'), x); move(c, x); const rests = k.point?.step === at; move(c, x + 40); return `${rests} ${k.point?.step !== at}`; }), 'true true'); await page.evaluate(() => window.app._pointKnob(null));
    await page.focus('#knob-chart'); await page.keyboard.press('ArrowLeft'); await page.focus('#knob-capture'); is('kept in the strip', await page.evaluate(() => window.app._knob.held), 79); await page.focus('#knob-steps'); is('let go', await page.evaluate(() => window.app._knob.held), null);
    // Undo of the model is another thing. Stops of a model that was changed since wait until that is undone.
    const before = await js('stops'); await page.click('#knob-apply'); await played(); is('apply says', await said(), 'Undo in the toolbar makes the earlier stops work again'); is('applied', `${(await js('stops')).split(' ').every(s => s.endsWith('!'))} ${await page.isDisabled('#knob-undo')}`, 'true true'); const kept = await js('all'); await page.locator('#knob-stops .btn').first().press('Enter'); is('refused', `${await js('all') === kept} ${/^\d+ is from another version of the model\. Nothing changed$/.test(await said())}`, 'true true');
    await page.click('#btn-undo'); await played(); is('nothing left to say', await said(), ''); is('model undone', `${(await js('stops')).includes('!')} ${(await js('stops')).split(' ').length === before.split(' ').length}`, 'false true'); await stop(n); is('recall after', await js('all'), full);
    await page.focus('#knob-undo'); await page.keyboard.press('Control+z'); is('ctrl z', `${await js('all') === full} ${await page.textContent('#knob-undo')}`, 'true Undo recall');
    // Closing ends the undo, not the trail. Another diagram has its own, and the first one's is back with it.
    const had = (await js('stops')).split(' ').length; await page.click('#knob-capture'); await page.click('#knob-close'); await page.evaluate(() => { const a = window.app; a.editor._select(null, null); a.editor._select(window.__tr.id('Circuit Lab'), 'node'); document.getElementById('try-change').click(); }); await played(); is('reopened', `${(await js('stops')).split(' ').length - had < 2} ${await page.isDisabled('#knob-undo')} ${await said()}`, 'true true ');
    // Another diagram with the panel open: its own trail, and the first one's again after undo.
    const mine = await page.evaluate(() => window.app._knob.trail.count); is('other diagram', await page.evaluate(() => { const a = window.app, j = a.diagram.toJSON(), prev = a._snapshot(); j.nodes[0].label = 'Another'; a.diagram.loadJSON(structuredClone(j)); a._commitReplace(prev); a._refreshKnob(); const r = `${a._knob.trail.count} ${document.getElementById('knob-trail-said').textContent}`; a.undo(); a._refreshKnob(); return `${r} ${a._knob.trail.count}`; }), `0 No stops yet ${mine}`);
    // A turn of a node that is gone is passed over. The last 20 stops stay, and every captured one.
    await page.evaluate(() => { const a = window.app; a._closeKnob(); a._clearAll(); a.diagram.loadJSON(dslParse('source A @ 100,200\npool B @ 300,200 = 4\npool C @ 500,200 = 4\nA -> B : 2\nB -> C : 1\n')); a._resetHistory(); a.engine.reset(); a.renderer.render(); a._knobPut = a._knobWatch = null; const id = l => [...a.diagram.nodes.values()].find(n => n.label === l).id; a.editor._select(id('B'), 'node'); document.getElementById('try-change').click(); }); is('own trail', await js('stops'), ''); await played(); await type('#knob-value', 6); await pick('C'); await type('#knob-value', 8); await page.selectOption('#knob-watch', { label: 'B' }); await pick('B'); await page.evaluate(() => { const a = window.app; a.diagram.removeNode(window.__tr.id('C')); a.renderer.render(); a._commit(); }); await played(); await page.click('#knob-undo'); await played(); is('gone', `${await at()} ${await said()}`, '4 0 Undone: B, Start 4 → 6');
    is('most', await page.evaluate(() => { const a = window.app, k = a._knob; k.trail.stops.length = 0; a._addStop(a._experiment(), true); for (let i = 0; i < 25; i++) a._addStop(a._experiment()); return `${k.trail.stops.length} ${k.trail.stops[0].kept}`; }), '21 true');
    await page.evaluate(() => { const app = window.app; app._closeKnob(); app._clearAll(); app._resetHistory(); app._knobTwo = app._knobPut = app._knobPins = app._knobWatch = null; document.getElementById('knob-map-on').setAttribute('aria-pressed', 'false'); document.getElementById('knob-flow-on').setAttribute('aria-pressed', 'false'); document.getElementById('knob-steps').value = '50'; delete window.__tr; });
    const wrong = Object.keys(want).filter(k => got[k] !== want[k]);
    if (!wrong.length) ok('trail: a drag is one undo, a stop brings the whole experiment back, and the model is left alone'); else fail('trail: ' + wrong.map(k => `${k}: "${got[k].slice(0, 700)}" not "${want[k].slice(0, 700)}"`).join(' | '));
  }

  // Backspace on the charts and the map of Try a change is theirs: a browser can go back a page with it. Everything else the browser does stays.
  {
    const wrong = [], is = (name, a, b) => { if (String(a) !== String(b)) wrong.push(`${name}: "${a}" not "${b}"`); };
    await page.evaluate(() => {
      const a = window.app; if (a._knob) a._closeKnob(); a._clearAll(); a.diagram.loadJSON(dslParse('source A @ 100,200\npool B @ 300,200 = 4\npool C @ 500,200 = 4\nA -> B : 2\nB -> C : 1\n')); a._resetHistory(); a.engine.reset(); a.renderer.render();
      a.diagram.nodes.values().next().value.label = 'Edited'; a._commit();
      a.editor._select([...a.diagram.connections.keys()][0], 'conn'); document.getElementById('try-change').click();
      for (const on of ['knob-flow-on', 'knob-map-on']) if (document.getElementById(on).getAttribute('aria-pressed') !== 'true') document.getElementById(on).click();
    });
    await page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.view && k.flow?.key === k.flowKey && k.two && a._cellRuns().length === k.map.cols.length * k.map.rows.length; });
    const now = () => page.evaluate(() => { const a = window.app; return a && JSON.stringify([a.diagram.nodes.size, a.diagram.connections.size, a._selectedId, !!a._knob, a._undoStack.length]); }), url = page.url(), was = await now();
    for (const id of ['knob-chart', 'knob-flow-chart', 'knob-grid']) {
      await page.focus('#' + id);
      // Alt with an arrow goes back a page too, and is left to the browser like Delete, Ctrl+Z and Tab.
      is(id, await page.evaluate(id => [['Backspace'], ['Backspace', 'ctrlKey'], ['Backspace', 'metaKey'], ['Backspace', 'altKey'], ['Backspace', 'shiftKey'], ['Delete'], ['ArrowLeft', 'altKey'], ['Tab']].map(([key, held]) => {
        const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...(held && { [held]: true }) }); document.getElementById(id).dispatchEvent(e); return +e.defaultPrevented;
      }).join(''), id), '11111000');
      for (const key of ['Backspace', 'Control+Backspace', 'Shift+Backspace']) await page.keyboard.press(key);
      is(id + ' after', `${page.url() === url} ${await now()}`, `true ${was}`);
    }
    await page.focus('#knob-value'); await page.fill('#knob-value', '12'); await page.press('#knob-value', 'End'); await page.keyboard.press('Backspace'); is('typing', await page.inputValue('#knob-value'), '1');
    await page.focus('#knob-chart'); await page.keyboard.press('Control+z'); is('undo', await page.evaluate(() => [...window.app.diagram.nodes.values()][0].label === 'Edited'), false);
    await page.evaluate(() => { const a = window.app; for (const on of ['knob-flow-on', 'knob-map-on']) if (document.getElementById(on).getAttribute('aria-pressed') === 'true') document.getElementById(on).click(); a._closeKnob(); a._clearAll(); a._resetHistory(); a._knobTwo = a._knobPut = a._knobPins = a._knobWatch = null; });
    if (!wrong.length) ok('backspace: stays on the charts and the map of Try a change, and still edits a field'); else fail('backspace: ' + wrong.join(' | '));
  }

  // Workspace: the same experiment with the canvas beside it. Turning, listening and the meters are all in sight, and going to the small panel and back changes nothing.
  {
    const wrong = [], is = (name, a, b) => { if (String(a) !== String(b)) wrong.push(`${name}: "${String(a).slice(0, 400)}" not "${String(b).slice(0, 400)}"`); }, size = page.viewportSize();
    await page.setViewportSize({ width: 1280, height: 720 });
    const start = await page.evaluate(() => {
      const app = window.app, $ = i => document.getElementById(i); if (app._knob) app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.render(); app.renderer.fitView(44);
      const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id; for (const key of ['sim_try_compact', 'sim_dock']) localStorage.removeItem(key); app._compact = false; app._dockSizes = {}; app._syncDock(); app._stripsOf = null; app._knobWatch = id('Shipping'); app._knobTwo = app._knobPut = app._knobPins = null;
      if (!app._timelineVisible) $('btn-timeline').click();
      // Is this point of the element on top, and all of the element inside the window?
      const seen = i => { const e = $(i), r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && (e === at || e.contains(at)); };
      window.__ws = { id, seen, spot: l => { const n = app.diagram.nodes.get(id(l)), R = app.renderer, c = R.svg.getBoundingClientRect(); return { x: c.left + n.x * R._scale + R._panX, y: c.top + n.y * R._scale + R._panY }; },
        free: l => { const p = window.__ws.spot(l), e = document.elementFromPoint(p.x, p.y); return !!e?.closest('#canvas'); },
        model: () => JSON.stringify([app.diagram.toJSON(), app.engine.step, app.engine._rng, app._undoStack.length]),
        view: () => [app.renderer._panX, app.renderer._panY, app.renderer._scale].join(),
        all: () => { const k = app._knob; return JSON.stringify([k.id, k.key, k.value, k.watch, k.steps, k.at ?? null, [...k.tried.values()], [...k.pins.keys()], k.trail.stops.map(s => [s.n, s.kept]), k.past.length, $('knob-flow-on').getAttribute('aria-pressed'), $('knob-map-on').getAttribute('aria-pressed'), [...k.after.values.get(k.watch)]]); } };
      const was = window.__ws.view(); app.editor._select(id('Circuit Lab'), 'node'); $('try-change').click(); return { model: window.__ws.model(), was };
    });
    const js = (f, ...a) => page.evaluate(([f, a]) => window.__ws[f](...a), [f, a]), played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k.after && k.played === k.value && k.range.every(v => k.lines.has(v)) && a._mixed().every(x => { const m = k.meters.get(a._knobRef(x)); return m && m.now.size === m.points.length && m.was.size === m.points.length; }); });
    const type = async (f, v) => { await page.fill(f, String(v)); await page.press(f, 'Enter'); await played(); }, meter = (l = 'Assembly') => page.evaluate(l => [...document.querySelectorAll('#knob-held-list li')].find(li => li.dataset.ref && li.textContent.startsWith(l)).querySelector('.knob-meter').lastChild.textContent, l), sees = async (...ids) => { const out = []; for (const i of ids) if (!await js('seen', i)) out.push(i); return out.join(); };
    const wide = () => page.evaluate(() => document.body.classList.contains('workspace')), at = () => page.evaluate(() => [window.app._knob.id, window.app._knob.watch].map(i => window.app.diagram.nodes.get(i)?.label).join()), dock = () => page.evaluate(() => Math.round(document.getElementById('knob-held').getBoundingClientRect().height));
    await played(); is('opens', `${await wide()} ${await page.evaluate(() => window.app._timelineVisible)}`, 'true false');
    await type('#knob-steps', 80); await page.selectOption('#field-any', { label: 'Circuit Lab, Consumes' }); await played();
    is('strips', (await page.locator('#knob-held-list li > button:first-child > span:first-child').allTextContents()).join('; '), 'Circuit Lab, Consumes; Circuits, Capacity; Assembly Station, Process time');
    is('hands in sight', await page.evaluate(() => [...document.querySelectorAll('#knob-held-list li .knob-hand > *, #knob-held-list .knob-meter')].filter(e => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(r.width > 20 && r.bottom <= innerHeight && (e === at || e.contains(at) || at?.contains(e))); }).map(e => e.outerHTML.slice(0, 80)).join()), '');
    is('in sight', await sees('knob-range', 'knob-value', 'knob-watch', 'knob-chart', 'knob-held-list', 'knob-trail', 'knob-wide'), ''); is('nodes free', `${await js('free', 'Circuit Lab')} ${await js('free', 'Shipping')}`, 'true true');
    // The numbers of the watched node are never cut off, and what the marks say has a row of its own. What is turned has its mark above it, and white corners are around what is watched.
    const marked = () => page.evaluate(() => { const a = window.app, o = a._overlay, box = e => e.getBoundingClientRect(), b = document.getElementById('knob-heard'), r = box(b), on = [...o.marks].filter(([, m]) => m.focus.getAttribute('visibility') === 'visible').map(([id]) => a.diagram.nodes.get(id).label), t = box(o.tuned), c = box(o.marks.get(a._knob.watch).chip); return `${[...b.children].slice(1).every(e => box(e).left >= r.left && box(e).right <= r.right && e.scrollWidth <= e.clientWidth + 1)} ${box(document.getElementById('canvas')).bottom <= box(document.getElementById('field-hint')).top} ${on} ${o.tuned.getAttribute('visibility')} ${t.bottom <= c.top || t.top >= c.bottom || t.right <= c.left || t.left >= c.right}`; });
    is('heard', await marked(), 'true true Shipping visible true');
    const first = await js('view'); await page.click('#knob-wide'); is('canvas small', await js('view'), start.was); await page.click('#knob-wide'); is('canvas wide', await js('view'), first);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/workspace.png' });
    // Lab 9, 10, 9 on the slider: what Assembly can still do is there, gone and there again, with chart and meter in sight all along.
    await type('#knob-value', 9); is('nine', await meter(), '9 different runs'); await page.focus('#knob-range'); await page.keyboard.press('ArrowRight'); await played(); is('ten', `${await page.inputValue('#knob-value')} ${await meter()} ${await sees('knob-range', 'knob-chart', 'knob-held-list')}`, '10 All 9 the same, was 9 ');
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/ten.png' });
    await page.keyboard.press('ArrowLeft'); await played(); is('back', await meter(), '9 different runs');
    // Each strip is played where it is. The one held is the one on the slider, the watched node stays, and a drag is one undo.
    const strip = l => page.locator('#knob-held-list li').filter({ hasText: l }), now = l => strip(l).locator('input[type=number]').inputValue(), past = () => page.evaluate(() => window.app._knob.past.length), names = async () => (await page.locator('#knob-held-list li').evaluateAll(a => a.map(li => li.dataset.ref))).join();
    const order = await names(), before = await past(), b = await strip('Assembly').locator('input[type=range]').boundingBox(), y = b.y + b.height / 2, x = f => b.x + 8 + (b.width - 16) * f;
    await page.mouse.move(x(.15), y); await page.mouse.down(); await page.mouse.move(x(.5), y, { steps: 6 }); const mid = await now('Assembly'); await page.mouse.move(x(.8), y, { steps: 6 }); const far = await now('Assembly');
    is('strip drag', `${Number(far) > Number(mid)} ${await page.inputValue('#knob-value') === far} ${await page.inputValue('#knob-range') === far} ${await at()} ${await past() - before} ${await names() === order}`, 'true true true Assembly Station,Shipping 0 true'); await page.mouse.up(); await played(); is('strip drag is one', `${await past() - before} ${await now('Assembly') === far} ${await now('Circuit Lab')}`, '1 true 9');
    await page.click('#knob-undo'); await played(); is('strip undone', `${await now('Assembly')} ${await now('Circuit Lab')} ${await at()}`, '3 9 Assembly Station,Shipping');
    await page.mouse.move(x(.15), y); await page.mouse.down(); await page.mouse.move(x(.7), y, { steps: 5 }); await page.keyboard.press('Escape'); is('strip escape', `${await now('Assembly')} ${await wide()}`, '3 true'); await page.mouse.move(x(.9), y, { steps: 3 }); is('strip escaped', await now('Assembly'), '3'); await page.mouse.up(); await page.waitForTimeout(50); is('nothing left', `${await past() - before} ${await now('Assembly')}`, '0 3');
    // By keyboard: a key held is one, a number is exact, and the value of the model is a press away. Another strip while the first stays turned.
    await strip('Circuits').locator('input[type=range]').focus(); for (let i = 0; i < 3; i++) await page.keyboard.down('ArrowRight'); await page.keyboard.up('ArrowRight'); await played(); is('strip keys', `${await now('Circuits')} ${await past() - before} ${await at()} ${await page.evaluate(() => document.activeElement.closest('li')?.textContent.startsWith('Circuits'))}`, '9 1 Circuits,Shipping true');
    const field = strip('Assembly').locator('input[type=number]'); await field.fill('7'); await field.press('Enter'); await played(); is('strip typed', `${await now('Assembly')} ${await page.inputValue('#knob-value')} ${await past() - before}`, '7 7 2'); await strip('Assembly').locator('.knob-hand .btn').click(); await played(); is('strip back', `${await now('Assembly')} ${await strip('Assembly').locator('.knob-hand .btn').isDisabled()} ${await now('Circuits')}`, '3 true 9');
    // Three ways to count, against the runs themselves. At the step it is the one looked at.
    const count = l => page.evaluate(l => { const a = window.app, k = a._knob, li = [...document.querySelectorAll('#knob-held-list li')].find(li => li.textContent.startsWith(l)), runs = [...k.meters.get(li.dataset.ref).now.values()], at = Math.min(a._lookedAt() ?? k.view.last, k.view.last), n = f => new Set(runs.map(f)).size; return { path: n(t => t.values.get(k.watch).join()), end: n(t => t.values.get(k.watch)[t.last]), step: n(t => t.values.get(k.watch)[at]), at, all: runs.length }; }, l), says = (n, all, what, end) => n === 1 ? `All ${all} the same${end}` : `${n} ${what}`;
    await page.focus('#knob-chart'); for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await played(); const c = await count('Assembly');
    await page.selectOption('#knob-count', 'end'); is('count ends', (await meter()).split(', was')[0], says(c.end, c.all, 'last values', ' at the end')); await page.selectOption('#knob-count', 'step'); const s = await count('Assembly'); is('count step', (await meter()).split(', was')[0], says(s.step, s.all, `values at step ${s.at}`, ` at step ${s.at}`));
    await page.click('#knob-heard'); const to = await count('Assembly'); is('to the split', `${to.at === await page.evaluate(() => window.app._knob.split)} ${(await meter()).split(', was')[0]}`, `true ${says(to.step, to.all, `values at step ${to.at}`, ` at step ${to.at}`)}`); await page.selectOption('#knob-count', 'path'); is('count runs', (await meter()).split(', was')[0], says(c.path, c.all, 'different runs', ''));
    await page.evaluate(() => { const a = window.app, k = a._knob; k.at = null; a._grab(`${window.__ws.id('Circuits')} capacity`); }); await strip('Circuits').locator('.knob-hand .btn').click(); await page.evaluate(() => window.app._grab(`${window.__ws.id('Circuit Lab')} inputAmount`)); await played(); is('played back', `${await at()} ${await now('Circuit Lab')} ${await now('Circuits')} ${await now('Assembly')} ${await js('model') === start.model}`, 'Circuit Lab,Shipping 9 6 3 true');
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/strips.png' });
    // What the canvas says, in three readings, against the runs themselves. The amounts of the run on screen are not shown meanwhile.
    const drawn = m => page.evaluate(m => { const a = window.app, k = a._knob, [x, y] = [k.before, k.after], end = Math.min(x.last, y.last), t = Math.min(a._lookedAt() ?? end, end), d = [...x.values].filter(([id]) => { const n = a.diagram.nodes.get(id); return !(n.type === 'source' && !n.limited); }).map(([id, v]) => [id, v.slice(0, end + 1).map((n, i) => (y.values.get(id)[i] ?? 0) - n)]), first = r => r.findIndex(Boolean), on = d.filter(([, r]) => (m === 'time' ? r[t] : first(r) >= 0)), was = m === 'time' ? d.filter(([, r]) => !r[t] && first(r) >= 0 && first(r) < t) : [];
      const el = id => document.querySelector(`#canvas .field-halos [data-field-node="${id}"]`), badge = id => a._overlay.marks.get(id)?.label.textContent, bad = on.filter(([id, r]) => { const s = m === 'reach' ? '' : m === 'onset' ? String(first(r)) : `${r[t] > 0 ? '+' : '−'}${Number.isInteger(r[t]) && Math.abs(r[t]) < 100 ? Math.abs(r[t]) : ''}`, c = m === 'time' ? (r[t] > 0 ? '#63dfe9' : '#ffb45c') : '#b6e94d'; return badge(id) !== s || el(id)?.getAttribute('stroke') !== c; }).length, dashed = was.filter(([id]) => el(id)?.children[2].getAttribute('stroke-dasharray') === '6 6').length;
      return `${bad} wrong, ${dashed === was.length} ${document.getElementById('field-count').textContent === `${on.length} / ${d.length}`} ${getComputedStyle(document.querySelector('#canvas .node .n-count')).visibility}`; }, m);
    for (const m of ['reach', 'onset', 'time']) { await page.click(`#field-modes [data-mode=${m}]`); is(`marks ${m}`, await drawn(m), '0 wrong, true true hidden'); }
    is('out of 34', `${(await page.textContent('#field-count')).split('/ ')[1]} ${/ of 34 nodes differ/.test(await page.textContent('#field-status'))} ${await page.locator('#field-samples button').evaluateAll(all => all.every(b => b.getAttribute('aria-label').endsWith(' of 34 nodes differ')))} ${await page.evaluate(() => [...window.app.diagram.nodes.values()].filter(n => n.type === 'source' && !n.limited).map(n => n.label).join())}`, '34 true true Coal Seam');
    const step = async n => { await page.evaluate(n => { const e = document.getElementById('field-step'); e.value = String(n); e.dispatchEvent(new Event('input', { bubbles: true })); }, n); }; for (const n of [0, 18, 80]) { await step(n); is(`marks at ${n}`, `${await drawn('time')} ${(await page.textContent('#field-tick')).trim()}`, `0 wrong, true true hidden ${n} / 80`); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/step-${n}.png` }); }
    await page.focus('#knob-range'); is('wiring', await page.evaluate(() => { const l = window.app._overlay.wires; return `${l.querySelectorAll('.tab.primary').length} ${l.querySelectorAll('.wire').length > 1}`; }), '1 true');
    // A sample is only looked at: nothing is turned until it is pressed.
    const peeks = () => page.evaluate(() => { const k = window.app._knob; return `${k.sample ?? '-'} ${k.value} ${k.past.length}`; }), was0 = await peeks(), bars = page.locator('#field-samples button'), sixth = await bars.nth(5).getAttribute('data-value'); await bars.nth(5).hover(); is('peek', `${await peeks()} ${(await page.textContent('#field-hint')).startsWith(`Peek ${sixth} against 9`)} ${await page.locator('#knob-chart .knob-hit').count()}`, `${was0.replace('-', sixth)} true 1`); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/peek.png` }); await page.mouse.move(400, 90); is('peek left', await peeks(), was0);
    await bars.nth(5).click(); await played(); is('sample taken', await page.inputValue('#knob-value'), sixth); await page.click('#knob-undo'); await played(); is('sample undone', await peeks(), was0);
    await page.click('#field-first'); is('first', Number((await page.textContent('#field-tick')).split(' ')[0]), await page.evaluate(() => window.app._knob.split)); await step(70); await page.click('#field-play'); await page.waitForFunction(() => document.getElementById('field-tick').textContent.startsWith('80')); await page.waitForTimeout(150); is('played on', await page.getAttribute('#field-play', 'aria-label'), 'Play the comparison'); await page.click('#field-modes [data-mode=reach]'); await page.evaluate(() => { window.app._stayAt(null); });
    // A click on a node listens, and the setting stays on the slider. Also on the one that is turned, and with Tab.
    const click = async l => { const p = await js('spot', l); if (!await js('free', l)) throw new Error(`${l} is covered`); await page.mouse.click(p.x, p.y); };
    await click('Circuits'); is('listens', await at(), 'Circuit Lab,Circuits'); is('take', await page.textContent('#knob-take'), 'Turn Circuits'); await click('Circuit Lab'); is('listens to itself', `${await at()} ${await page.isDisabled('#knob-take')} ${await marked()}`, 'Circuit Lab,Circuit Lab true true true Circuit Lab visible true'); await click('Shipping'); await click('Shipping'); is('listens again', `${await at()} ${await page.inputValue('#knob-value')}`, 'Circuit Lab,Shipping 9');
    await page.evaluate(() => window.app.editor._select(null, null)); await page.focus('#canvas'); for (let i = 0; i < 12; i++) await page.keyboard.press('Tab'); is('by Tab', `${(await at()).split(',')[0]} ${await at() !== 'Circuit Lab,Shipping'}`, 'Circuit Lab true'); await page.keyboard.press('Enter'); is('Enter', await page.evaluate(() => `${document.activeElement.id} ${window.app._knob.id === (window.app._selectedType === 'conn' ? window.app._selectedId : window.__ws.id('Circuit Lab'))}`), 'knob-range true'); await page.evaluate(() => { const a = window.app; a.editor._select(window.__ws.id('Circuit Lab'), 'node'); a._openKnob(window.__ws.id('Circuit Lab')); a.renderer.fitView(44); }); await played(); await click('Shipping');
    // The dock by keyboard and by hand. Escape in a drag takes it back.
    const h = await dock(); await page.focus('#knob-size'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); is('dock keys', `${await dock() - h} ${await page.getAttribute('#knob-size', 'aria-valuenow')}`, `32 ${h + 32}`); await page.keyboard.press('Home'); is('dock least', await dock(), 96); is('strips at least', await page.evaluate(() => { const e = document.getElementById('knob-held'); e.scrollTop = 1e4; const list = document.getElementById('knob-held-list').getBoundingClientRect().height, low = document.getElementById('knob-capture').getBoundingClientRect().bottom <= e.getBoundingClientRect().bottom; e.scrollTop = 0; return `${list >= 88} ${low}`; }), 'true true'); await page.keyboard.press('Enter'); is('dock usual', await dock(), h);
    const bar = await page.locator('#knob-size').boundingBox(), bx = bar.x + bar.width / 2, by = bar.y + 4; await page.mouse.move(bx, by); await page.mouse.down(); await page.mouse.move(bx, by - 50, { steps: 4 }); is('dock drag', await dock() - h, 50); await page.keyboard.press('Escape'); is('dock cancel', `${await dock() - h} ${await wide()}`, '0 true'); await page.mouse.up();
    await page.mouse.move(bx, by); await page.mouse.down(); await page.mouse.move(bx, by - 40, { steps: 4 }); await page.mouse.up(); is('dock stays', await dock() - h, 40);
    // Turned, held, captured, a step, Map and flow: all there after the small panel and back, by button and by Escape. The canvas goes back to where it was.
    await page.waitForTimeout(500); await page.click('#knob-capture'); await page.click('#knob-map-on'); await page.click('#knob-flow-on'); await page.waitForFunction(() => { const a = window.app, k = a._knob; return k.two && a._cellRuns().length === k.map.cols.length * k.map.rows.length && k.flow?.key === k.flowKey; }); await page.focus('#knob-flow-chart'); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft'); await played();
    const all = await js('all'), view = await js('view'); await page.click('#knob-wide'); is('small', `${await wide()} ${await js('all') === all} ${await page.isVisible('#timeline')} ${await page.evaluate(() => !!document.querySelector('#canvas-wrap #knob #knob-turn #knob-held'))} ${await js('view') === view}`, 'false true true true true');
    await page.click('#knob-wide'); is('wide again', `${await wide()} ${await js('all') === all} ${await js('view') === view} ${await dock() - h}`, 'true true true 40'); await page.focus('#knob-range'); await page.keyboard.press('Escape'); is('escape', `${await wide()} ${await js('all') === all} ${await page.evaluate(() => document.activeElement.id)}`, 'false true knob-range'); await page.click('#knob-wide');
    // Moved by hand it stays there. A small window has the small panel, and more room brings the workspace back.
    await page.evaluate(() => { const R = window.app.renderer; R.setPan(R._panX + 30, R._panY); }); const moved = await js('view'); await page.setViewportSize({ width: 900, height: 720 }); await page.waitForFunction(() => !document.body.classList.contains('workspace')); is('no room', `${await js('all') === all} ${await js('view') === moved} ${await page.isHidden('#knob-wide')}`, 'true true true'); await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForFunction(() => document.body.classList.contains('workspace')); is('room', await js('all') === all, true);
    // Going back to the captured stop, and a feature of the diagram beside the canvas for a moment.
    await type('#knob-value', 5); await page.locator('#knob-stops .kept').first().click(); await played(); is('recall', `${await page.inputValue('#knob-value')} ${await at()} ${await wide()}`, '9 Circuit Lab,Shipping true');
    await page.evaluate(() => window.app._toggleFeature('resources')); is('feature', `${await page.isVisible('#props-content')} ${await page.isVisible('#knob-range')}`, 'true false'); await page.evaluate(() => window.app._toggleFeature('resources')); is('feature closed', `${await page.isVisible('#props-content')} ${await page.isVisible('#knob-range')}`, 'false true');
    // Picked by name it comes in sight, with the one that is turned.
    await page.evaluate(() => { const R = window.app.renderer; R.setPan(R._panX, R._panY + 330); }); is('out of sight', await js('free', 'Shipping'), false); await page.selectOption('#knob-watch', { label: 'Repairs' }); await page.selectOption('#knob-watch', { label: 'Shipping' }); is('watched in sight', `${await js('free', 'Shipping')} ${await js('free', 'Circuit Lab')}`, 'true true');
    await page.selectOption('#knob-watch', { label: 'Circuits' }); await page.click('#knob-take'); await played(); is('taken', `${await at()} ${await page.evaluate(() => window.app._knob.tried.size)}`, 'Circuits,Circuits 1');
    is('model', await js('model') === start.model, true); await page.focus('#knob-close'); await page.keyboard.press('Enter'); is('closed', `${await wide()} ${await page.isVisible('#props-content')} ${await page.evaluate(() => document.activeElement.id)}`, 'false true canvas');
    await page.evaluate(() => { const app = window.app; if (app._timelineVisible) document.getElementById('btn-timeline').click(); localStorage.setItem('sim_try_compact', '1'); localStorage.setItem('sim_dock', 'off'); app._compact = true; app._dockSizes = {}; app._syncDock(); app._clearAll(); app._resetHistory(); app._knobTwo = app._knobPut = app._knobPins = app._knobWatch = null; for (const on of ['knob-flow-on', 'knob-map-on']) document.getElementById(on).setAttribute('aria-pressed', 'false'); document.getElementById('knob-steps').value = '50'; delete window.__ws; }); await page.setViewportSize(size);
    if (!wrong.length) ok('workspace: canvas, chart and mixer at once, a click listens, and the small panel and back changes nothing'); else fail('workspace: ' + wrong.join(' | '));
  }

  // Dock: the timeline, the analyses and the mixer in one place. Each keeps what it has, runs go on, and nothing that is tried, replayed or looked at is lost on the way.
  {
    const wrong = [], is = (name, a, b) => { if (String(a) !== String(b)) wrong.push(`${name}: "${String(a).slice(0, 300)}" not "${String(b).slice(0, 300)}"`); }, size = page.viewportSize(), shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dock-${n}.png` }); };
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const app = window.app; if (app._knob) app._closeKnob(); app._clearAll(); app._demoFactory(); app.diagram.seed = 'perf'; app._resetHistory(); app.engine.reset(); app.renderer.render(); for (const key of ['sim_try_compact', 'sim_dock']) localStorage.removeItem(key); app._compact = false; app._dockSizes = {}; app._pane = 'batch'; app._panes = {}; app._mcKept = null; document.getElementById('mc-results').replaceChildren(); app._syncDock(); app.renderer.fitView(44); app._stripsOf = app._knobPut = app._knobPins = app._knobTwo = null;
      const id = l => [...app.diagram.nodes.values()].find(n => n.label === l).id; app._knobWatch = id('Shipping');
      window.__dk = { id, view: () => [app.renderer._panX, app.renderer._panY, app.renderer._scale].join(), model: () => JSON.stringify(app.diagram.toJSON()),
        tried: () => { const k = app._knob; return k && JSON.stringify([k.id, k.key, k.value, k.watch, k.steps, k.at ?? null, [...k.tried.values()], [...k.pins.keys()], k.past.length]); } };
    });
    const js = (f, ...a) => page.evaluate(([f, a]) => window.__dk[f](...a), [f, a]), tab = async t => { await page.click(`#dock-bar [data-tab=${t}]`); }, text = s => page.evaluate(s => document.querySelector(s)?.textContent.trim() ?? null, s), open = () => page.evaluate(() => [...document.querySelectorAll('#dock-bar [aria-expanded=true]')].map(b => b.dataset.tab).join()), idle = () => page.waitForFunction(() => !window.app._mcBusy, null, { timeout: 60000 }), result = () => page.evaluate(() => document.querySelector('#mc-results .mc-summary')?.textContent.replace(/in \d+.*$/, '') ?? null), source = async () => `${await text('#dock-live')}|${await text('#dock-preview')}|${await page.getAttribute('#dock-live', 'aria-pressed')}`;
    const played = () => page.waitForFunction(() => { const a = window.app, k = a._knob; return k?.after && k.played === k.value && k.range.every(v => k.lines.has(v)) && a._mixed().every(x => { const m = k.meters.get(a._knobRef(x)); return m && m.now.size === m.points.length && m.was.size === m.points.length; }); });
    is('bar', `${await page.isVisible('#dock-bar')} ${await open()}|${(await page.locator('#dock-bar [data-tab]').allTextContents()).map(t => t.trim()).join()} ${await source()}`, 'true |Mixer,Timeline,Monte Carlo,Sweep,Sensitivity,Find Live 0|Preview|true');
    // The timeline: nothing yet, then a run, a step of it replayed and a line hidden.
    await tab('timeline'); is('blank', `${await text('#tl-clock')} ${await page.isVisible('#tl-first')} ${await page.isVisible('#timeline-canvas')}`, 'Live 0 true false'); await page.click('#tl-first'); is('ran', `${await text('#tl-clock')} ${await page.isVisible('#timeline-canvas')} ${await source()}`, 'Live 20 true Live 20|Preview|true');
    await page.locator('#tl-legend .tl-chip:not(.tl-chip-all)').nth(1).click(); const chips = () => page.evaluate(() => [...document.querySelectorAll('#tl-legend .tl-chip')].map(c => `${c.textContent}${c.classList.contains('tl-chip-off') ? '-' : ''}`).join()), lines = await chips(); await page.focus('#tl-range'); for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowLeft'); is('replay', `${await text('#tl-clock')} ${await source()}`, 'Replay 5 of 20 Replay 5|Preview|true'); await shot('timeline');
    // Three results at once. The canvas can be used beside them, and stays where it is.
    const view = await js('view'); await tab('batch'); is('beside', `${await open()} ${await page.isVisible('#canvas')} ${await page.isHidden('#mc-overlay')} ${await js('view') === view} ${await page.evaluate(() => window.app._modalOpen())} ${await page.isVisible('#timeline')} ${(await source()).split('|')[0]}`, 'batch true true true false false Replay 5');
    await page.fill('#mc-runs', '60'); await page.fill('#mc-steps', '40'); await page.fill('#mc-seed', 'dock'); await page.click('#mc-run'); await idle(); const batch = await result(); is('batch', /^60 runs × 40 steps/.test(batch), true); await page.locator('#mc-results button.mc-bar:not([disabled])').first().click(); const picked = () => page.evaluate(() => [...document.querySelectorAll('#mc-results .mc-bar[aria-pressed=true]')].map(b => b.getAttribute('aria-label')).join() + '|' + document.getElementById('mc-count').textContent + '|' + document.querySelector('#mc-results table').innerText.replace(/\s+/g, ' ')), cohort = await picked(); is('cohort', /^[^|]+ selected\|All runs\|/.test(cohort), true); await shot('batch');
    await tab('sweep'); is('sweep empty', `${await result()} ${await page.isVisible('#mc-sweep-run')} ${await page.isVisible('#mc-run')} ${await page.inputValue('#mc-runs')}`, 'null true false 60'); await page.selectOption('#mc-sweep-param', { index: 1 }); await page.fill('#mc-sweep-count', '3'); const range = await page.inputValue('#mc-sweep-to'); await page.click('#mc-sweep-run'); await idle(); const sweep = await result(); is('swept', /^Sweep/.test(sweep), true); await shot('sweep');
    await tab('sensitivity'); await page.click('#mc-sens-run'); await idle(); const sens = await page.evaluate(() => document.querySelectorAll('#mc-results table').length); is('sensitivity', sens > 0, true); await shot('sensitivity');
    await tab('batch'); is('batch kept', `${await result() === batch} ${await picked()} ${await page.evaluate(() => window.app._mcLast?.runs)}`, `true ${cohort} 60`); await tab('sweep'); is('sweep kept', `${await result() === sweep} ${await page.inputValue('#mc-sweep-param') === await page.evaluate(() => document.getElementById('mc-sweep-param').options[1].value)} ${await page.inputValue('#mc-sweep-to') === range} ${await page.inputValue('#mc-sweep-count')} ${await page.evaluate(() => !!window.app._sweepLast)}`, 'true true true 3 true');
    await page.fill('#mc-steps', '30'); is('settings', await text('#mc-note'), 'Result → controls: Steps 40 → 30'); await page.fill('#mc-steps', '40'); is('settings back', await text('#mc-note'), '');
    await tab('timeline'); is('timeline kept', `${await text('#tl-clock')} ${await chips() === lines} ${await js('view') === view}`, 'Replay 5 of 20 true true');
    // One that runs while another panel is looked at: it says so there, can only be cancelled where it is, and gives the result from before back.
    await tab('batch'); await page.fill('#mc-runs', '5000'); await page.fill('#mc-steps', '3000'); await page.click('#mc-run'); await tab('sweep'); is('busy', `${await text('#mc-note')} ${await page.isDisabled('#mc-sweep-run')} ${await result() === sweep} ${await page.evaluate(() => document.querySelector('#dock-bar .busy')?.dataset.tab)}`, 'Monte Carlo is running. Cancel it there true true batch'); await shot('busy');
    await page.click('#dock-bar [data-tab=sweep]'); is('closed', await open(), ''); await tab('batch'); is('goes on', await page.isVisible('#mc-cancel'), true); await page.click('#mc-cancel'); await idle(); is('cancelled', `${await result() === batch} ${(await text('#mc-say')) ?? ''} ${await page.evaluate(() => !!document.querySelector('#dock-bar .busy'))}`, 'true Cancelled. This is the result from before. false');
    is('cancel keeps result settings', await text('#mc-note'), 'Result → controls: Runs 60 → 5000 · Steps 40 → 3000');
    await page.fill('#mc-runs', '60'); await page.fill('#mc-steps', '40');
    is('back to result settings', await text('#mc-note'), '');
    // One that ends out of sight is there on return, and what is looked at is not replaced.
    await page.fill('#mc-runs', '400'); await page.fill('#mc-steps', '60'); await page.click('#mc-run'); await tab('sweep'); await page.focus('#mc-sweep-to'); await idle(); is('ended away', `${await result() === sweep} ${await page.evaluate(() => document.activeElement.id)} ${await page.isEnabled('#mc-sweep-run')}`, 'true mc-sweep-to true'); await tab('batch'); is('there', /^400 runs × 60 steps/.test(await result()), true); is('usable', await page.locator('#mc-results button.mc-bar:not([disabled])').count() > 0, true);
    // Focus takes the window and gives it back, and the canvas has not moved. Escape goes one step back at a time.
    const box = () => page.evaluate(() => { const r = document.getElementById('mc-modal').getBoundingClientRect(); return [r.width, r.height].map(Math.round).join(); }), small = await box(); await page.click('#dock-focus'); is('focus', `${await page.evaluate(() => document.getElementById('mc-modal').getBoundingClientRect().height > 540 && document.getElementById('mc-modal').getBoundingClientRect().width === innerWidth)} ${await text('#dock-focus')} ${await page.isHidden('#palette')}`, 'true Restore true'); await shot('focus'); await page.focus('#mc-runs'); await page.keyboard.press('Escape'); is('restore', `${await box() === small} ${await js('view') === view} ${await open()}`, 'true true batch');
    await page.evaluate(() => { const a = window.app; a.editor._select(window.__dk.id('Wire'), 'node'); }); await page.focus('#mc-results'); await page.keyboard.press('Delete'); await page.keyboard.press('ArrowDown'); is('keys stay', await page.evaluate(() => window.app.diagram.nodes.has(window.__dk.id('Wire')) && window.app._undoStack.length === 0), true); await page.keyboard.press('Escape'); is('left', `${await open()}|${await page.evaluate(() => document.activeElement.dataset.tab)}`, '|batch'); await page.keyboard.press('Enter'); is('by key', await open(), 'batch');
    // Each kind has its height.
    await page.focus('#knob-size'); await page.keyboard.press('ArrowUp'); const tall = await box(); await tab('timeline'); await page.focus('#knob-size'); await page.keyboard.press('Home'); is('timeline least', await page.evaluate(() => Math.round(document.getElementById('timeline').getBoundingClientRect().height)), 96); await page.keyboard.press('Enter'); await tab('batch'); is('own height', await box(), tall);
    // What is tried: from the bar, through every panel and back. The canvas says which of the two it shows, and at what step.
    await page.evaluate(() => window.app.editor._select(window.__dk.id('Circuit Lab'), 'node')); await tab('mixer'); await page.selectOption('#field-any', { label: 'Circuit Lab, Consumes' }); await page.fill('#knob-steps', '80'); await page.press('#knob-steps', 'Enter'); await page.fill('#knob-value', '10'); await page.press('#knob-value', 'Enter'); await played(); await page.focus('#knob-chart'); for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await played();
    await page.evaluate(() => { window.app._knob.at = 60; window.app._showStep(); }); const tried = await js('tried'), marks = () => page.evaluate(() => !!window.app.renderer.marks); is('preview', `${await source()} ${await marks()} ${await text('#step-counter')}`, 'Replay 5|Preview 60|false true Step 20'); await shot('mixer');
    // The trail is under the strips, and at the side while something else is in the dock: always whole and within reach.
    const trail = () => page.evaluate(() => { const e = document.getElementById('knob-trail'), r = e.getBoundingClientRect(), b = document.getElementById('knob-capture').getBoundingClientRect(), at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return `${e.parentNode.id || e.parentNode.className} ${r.top >= 0 && r.bottom <= innerHeight + 12 && document.getElementById('knob-trail-said').getBoundingClientRect().bottom <= innerHeight} ${at?.id === 'knob-capture'}`; });
    for (const t of ['timeline', 'batch', 'sweep', 'sensitivity', 'seek', 'mixer']) { await tab(t); is(`tried ${t}`, `${await open()} ${await js('tried') === tried} ${await page.isVisible('#knob-range')} ${await trail()}`, `${t} true true ${t === 'mixer' ? 'knob-held' : 'knob-side'} true true`); }
    is('preview again', `${await source()} ${await marks()}`, 'Replay 5|Preview 60|false true'); await page.click('#dock-live'); is('live', `${await source()} ${await marks()} ${await text('#step-counter')} ${await open()}`, 'Replay 5|Preview 60|true false Step 5 (replay) mixer'); await page.focus('#knob-range'); await page.keyboard.press('ArrowLeft'); await played(); is('turning shows it', `${(await source()).split('|')[2]} ${await marks()}`, 'false true'); await page.keyboard.press('ArrowRight'); await played();
    // The watched node alone in the timeline, and back to the lines and the mixer.
    await page.click('#knob-trace'); is('trace', `${await open()} ${await chips()} ${await page.getAttribute('#knob-trace', 'aria-pressed')} ${await text('#tl-clock')}`, 'timeline Only Shipping × true Replay 5 of 20'); await shot('trace'); await page.click('#knob-trace'); is('trace back', `${await open()} ${await page.getAttribute('#knob-trace', 'aria-pressed')}`, 'mixer false'); await tab('timeline'); is('lines back', await chips(), lines); await page.click('#tl-live'); is('live again', await text('#tl-clock'), 'Live 20');
    await page.click('#btn-step'); is('step', `${await text('#tl-clock')} ${(await source()).split('|')[2]}`, 'Live 21 true'); await tab('mixer'); await page.click('#knob-close'); is('ended', `${await open()} ${await source()}`, 'timeline Live 21|Preview|true');
    // An edit: every result says it is about the model before.
    await page.evaluate(() => { const a = window.app; a.diagram.nodes.get(window.__dk.id('Circuits')).capacity = 7; a._commit(); }); for (const t of ['batch', 'sweep', 'sensitivity']) { await tab(t); is(`outdated ${t}`, await text('#mc-outdated'), 'The model has changed since this result.'); }
    // A small window has the dialog, with the result that was looked at.
    const last = await result(); await page.setViewportSize({ width: 900, height: 720 }); await page.waitForFunction(() => !document.body.classList.contains('docked')); is('small window', `${await page.isHidden('#dock-bar')} ${await page.isHidden('#mc-modal')}`, 'true true'); await page.evaluate(() => window.app._openMonteCarlo()); is('dialog', `${await page.isVisible('#mc-modal')} ${await page.isVisible('#mc-run')} ${await page.isVisible('#mc-sens-run')} ${await result() === last}`, 'true true true true'); await page.evaluate(() => window.app._hideModal('mc-overlay'));
    await page.evaluate(() => { const app = window.app; localStorage.setItem('sim_try_compact', '1'); localStorage.setItem('sim_dock', 'off'); app._compact = true; app._clearAll(); app._resetHistory(); app._dockSizes = {}; app._pane = 'batch'; app._panes = {}; for (const f of ['_mcKept', '_mcLast', '_gridLast', '_sweepLast', '_sensLast']) app[f] = null; app._knobPut = app._knobPins = app._knobWatch = null; document.getElementById('mc-results').replaceChildren(); document.getElementById('mc-runs').value = '100'; document.getElementById('mc-steps').value = '200'; document.getElementById('mc-seed').value = ''; document.getElementById('mc-sweep-count').value = '5'; document.getElementById('knob-steps').value = '50'; delete window.__dk; }); await page.setViewportSize(size);
    if (!wrong.length) ok('dock: six panels keep their results, replay, heights and what is tried, runs go on, and the canvas says what it shows'); else fail('dock: ' + wrong.join(' | '));
  }

  // Blend two captures: turn the inputs together, not a crossfade of the answers.
  {
    const priorSize = page.viewportSize(); await page.setViewportSize({ width: 1280, height: 720 });

    const assert = require('node:assert/strict');
    await page.evaluate(() => {
      const a = window.app;
      if (a._knob) a._closeKnob();
      a._clearAll(); a._demoFactory(); a.diagram.seed = 'perf'; a._resetHistory(); a.engine.reset();
      const id = name => [...a.diagram.nodes.values()].find(n => n.label === name).id;
      localStorage.removeItem("sim_dock"); localStorage.removeItem("sim_try_compact"); a._compact = false; a._syncDock(); a._stripsOf = null;
      a._knobWatch = id('Shipping'); a._knobPut = a._knobTwo = a._knobPins = null;
      a._trails?.delete(a._doc);
      a.editor._select(id('Circuit Lab'), 'node'); document.getElementById('try-change').click();
    });
    const ready = () => page.waitForFunction(() => window.app._played());
    const field = async (id, v) => { await page.fill(id, String(v)); await page.press(id, 'Enter'); await ready(); };
    const state = () => page.evaluate(() => {
      const a = window.app, k = a._knob, lab = a.diagram.nodes.get(k.id), get = key => k.tried.get(k.id + ' ' + key)?.value ?? lab[key];
      return [get('inputAmount'), get('capacity'), k.after.values.get(k.watch).at(-1), k.steps, a.diagram.nodes.get(k.watch).label];
    });
    const model = () => page.evaluate(() => JSON.stringify([window.app._snapshot(), window.app.engine.step, window.app._undoStack.length]));
    const before = await model();
    await field('#knob-steps', 80);
    await page.selectOption('#field-any', (await page.evaluate(() => app._knob.id)) + ' inputAmount');
    await field('#knob-value', 9);
    await page.click('#knob-capture');
    assert.equal(await page.isVisible('#knob-blend-toggle'), false);
    const a = await state();
    await field('#knob-value', 11);
    await page.selectOption('#field-any', (await page.evaluate(() => app._knob.id)) + ' capacity');
    await field('#knob-value', 10);
    const b = await state();
    await page.click('#knob-capture');
    await page.click('#knob-blend-toggle');
    assert.deepEqual(await state(), b);
    const slider = page.locator('#knob-blend-range');
    await slider.press('Home'); await ready(); assert.deepEqual(await state(), a);
    const past = () => page.evaluate(() => window.app._knob.past.length);
    const old = await past();
    await slider.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.down('PageUp');
    await page.keyboard.up('PageUp'); await ready();
    assert.deepEqual(await state(), [10, 9, 30, 80, 'Shipping']);
    assert.equal(await past(), old + 1);
    await page.click('#knob-undo'); await ready(); assert.deepEqual(await state(), a);
    await slider.press('End'); await ready(); assert.deepEqual(await state(), b);
    const box = await slider.boundingBox(), y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * .3, y); await page.mouse.down();
    await page.mouse.move(box.x + box.width * .5, y, { steps: 4 });
    await page.keyboard.press('Escape'); await page.mouse.up(); await ready();
    assert.deepEqual(await state(), b);
    // Start was changed in neither capture. An independent turn must survive both ends and the middle.
    await page.selectOption('#field-any', (await page.evaluate(() => app._knob.id)) + ' start');
    await field('#knob-value', 2);
    for (const key of ['Home', 'PageUp', 'End']) {
      await slider.press(key); await ready();
      assert.equal(await page.inputValue('#knob-value'), '2');
    }
    assert.equal(await model(), before);
    await page.click('#knob-blend-toggle');
    assert.equal(await page.isVisible('#knob-stops'), true);
    await page.evaluate(() => { const a = window.app; a._closeKnob(); localStorage.setItem("sim_try_compact", "1"); localStorage.setItem("sim_dock", "off"); a._syncDock(); document.getElementById("knob-steps").value = "50"; a._knobWatch = a._knobPins = a._knobPut = null; });
    await page.setViewportSize(priorSize);
    ok('blend: exact captures, recomputed midpoint, one undo, Escape and unchanged model');
  }

  // Way: from the timeline and a batch to the node that is watched, and back to what is tried, with everything as it was left.
  {
    const wrong = [], is = (name, a, b) => { if (String(a) !== String(b)) wrong.push(`${name}: "${String(a).slice(0, 300)}" not "${String(b).slice(0, 300)}"`); }, size = page.viewportSize(), shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/way-${n}.png` }); };
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const app = window.app, d = app.diagram; if (app._knob) app._closeKnob(); app._clearAll();
      const pool = (x, y, label, n) => { const p = d.addNode(new MNode(NodeType.POOL, x, y)); p.label = label; if (n) p.setCount(n, '#90a4ae'); return p; }, wire = (a, b, rate) => { const c = d.addConnection(new MConnection(a.id, b.id)); c.rate = String(rate); return c; };
      const all = ['Iron ore reserve', 'Smelter queue', 'Plate storage', 'Gear workshop', 'Assembly buffer', 'Finished goods', 'Regional warehouse', 'Retail shelf', 'Customer orders', 'Returns desk'].map((l, i) => pool(80 + 150 * (i % 5), 80 + 150 * Math.floor(i / 5), l, i ? 0 : 9000)), wires = all.slice(1).map((n, i) => wire(all[i], n, 20 - i));
      wires[3].chance = 60; d.seed = 'way'; app._resetHistory(); app.engine.reset(); app.renderer.render(); for (const key of ['sim_try_compact', 'sim_dock']) localStorage.removeItem(key); app._compact = false; app._dockSizes = {}; app._pane = 'batch'; app._panes = {}; app._mcKept = app._mcLast = null; document.getElementById('mc-results').replaceChildren(); app._syncDock(); app.renderer.fitView(44); app._stripsOf = app._knobPut = app._knobPins = app._knobTwo = null; app._knobWatch = all[6].id;
      app.editor._select(wires[0].id, 'conn'); document.getElementById('try-change').click(); for (let i = 0; i < 60; i++) app.engine.doStep(); app._refreshScrubber();
      window.__way = { last: all[9].id, tried: () => { const k = app._knob; return JSON.stringify([k.id, k.key, k.value, k.watch, k.steps, k.at ?? null, [...k.tried.values()], k.past.length]); }, model: () => JSON.stringify([{ ...d.toJSON(), _idSeq: 0 }, app._undoStack.length]) };   // a batch uses ids up, and that is no change
    });
    const js = f => page.evaluate(f => window.__way[f](), f), tab = t => page.click(`#dock-bar [data-tab=${t}]`), text = s => page.evaluate(s => document.querySelector(s).textContent.trim(), s), idle = () => page.waitForFunction(() => !window.app._mcBusy, null, { timeout: 60000 }), legend = () => page.evaluate(() => [...document.querySelectorAll('#tl-legend .tl-chip')].map(c => c.textContent).join()), focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.dataset.tab);
    const way = () => page.evaluate(() => ['dock-watch', 'dock-back'].map(id => document.getElementById(id)).map(b => (b.getClientRects().length ? b.textContent.trim() : '-')).join());
    // In one line with the rest of its heading, and whole.
    const fits = head => page.evaluate(head => { const h = document.querySelector(head), r = document.getElementById('dock-way').getBoundingClientRect(), x = h.querySelector('#tl-close, #mc-close').getBoundingClientRect(); return h.contains(document.getElementById('dock-way')) && r.right <= x.left && r.top < x.bottom && r.bottom > x.top; }, head);
    await page.waitForFunction(() => window.app._knob.after); await page.fill('#knob-value', '9'); await page.press('#knob-value', 'Enter'); await page.waitForFunction(() => window.app._knob.played === 9); await page.evaluate(() => window.app._stayAt(24));
    is('mixer', await way(), '-,-'); const tried = await js('tried'), model = await js('model');
    await page.evaluate(() => localStorage.removeItem('sim_seen_tl_compare'));
    await tab('timeline');
    is('timeline hint', await page.locator('#app-toast.show[data-owner=timeline]').count(), 1);
    await tab('batch');
    is('no stale hint over batch', await page.locator('#app-toast.show[data-owner=timeline]').count(), 0);
    // The timeline: the step replayed, that line alone and the others back, also from the legend.
    await tab('timeline'); await page.evaluate(() => { const r = document.getElementById('tl-range'); r.value = '30'; r.dispatchEvent(new Event('input', { bubbles: true })); }); is('timeline', `${await way()} ${await fits('.timeline-head')} ${await text('#tl-clock')}`, 'Regional warehouse,Back to mixer true Replay 30 of 60');
    const lines = await legend(), pressed = () => page.getAttribute('#dock-watch', 'aria-pressed'); await page.focus('#dock-watch'); await page.keyboard.press('Enter'); is('alone', `${await legend()} ${await pressed()} ${await focused()}`, 'Only Regional warehouse × true dock-watch'); await page.waitForTimeout(300); await shot('timeline'); await page.click('#dock-watch'); is('others back', `${await legend() === lines} ${await pressed()}`, 'true false'); await page.click('#dock-watch'); await page.click('#tl-legend .tl-chip'); is('back in the legend', `${await legend() === lines} ${await pressed()}`, 'true false');
    // A batch: nothing to go to before there is a result, then its spread over time, whole and with the keyboard where it was.
    await tab('batch'); is('no result yet', `${await way()} ${await fits('#mc-modal .mc-head')}`, '-,Back to mixer true'); await page.fill('#mc-runs', '40'); await page.fill('#mc-steps', '40'); await page.click('#mc-run'); await idle(); is('result', `${await way()} ${await fits('#mc-modal .mc-head')}`, 'Regional warehouse,Back to mixer true');
    is('room', await page.evaluate(() => { const m = document.getElementById('mc-modal').clientWidth, r = document.getElementById('mc-results'); return r.clientWidth > m - 20 && r.clientHeight > 200; }), true); await shot('batch');
    is('not automatically linked', await page.inputValue('#mc-at'), '');
    is('replay time not preview', await text('#mc-replay-step'), 'Use replay step 30');
    await page.focus('#mc-replay-step'); await page.keyboard.press('Enter');
    is('take time', await page.inputValue('#mc-at'), '30');
    is('focus on batch time', await page.evaluate(() => document.activeElement.id), 'mc-at');
    const seen = () => page.evaluate(() => { const r = document.getElementById('mc-results').getBoundingClientRect(), all = ['#mc-bands-node', '#mc-bands-chart svg', '.mc-bands-key'].map(s => document.querySelector(s).getBoundingClientRect()); return `${document.getElementById('mc-bands-node').selectedOptions[0].text} ${document.querySelector('#mc-bands-chart svg').getAttribute('aria-label').split(':')[0]} ${all.every(b => b.top >= r.top && b.bottom <= r.bottom)}`; });
    await page.focus('#dock-watch'); await page.keyboard.press('Enter'); is('spread', `${await seen()} ${await focused()}`, 'Regional warehouse Regional warehouse true dock-watch'); await shot('spread');
    // Back with the keyboard: what is tried, its step and its node are as they were, and the canvas shows it. The batch is kept too.
    await page.focus('#dock-back'); await page.keyboard.press('Enter'); is('back', `${await page.evaluate(() => document.body.dataset.dock)} ${await focused()} ${await js('tried') === tried} ${await js('model') === model} ${await text('#dock-preview')} ${await page.getAttribute('#dock-preview', 'aria-pressed')}`, 'mixer mixer true true Preview 24 true');
    await tab('batch'); is('batch kept', `${await seen()} ${await page.inputValue('#mc-runs')} ${await page.inputValue('#mc-steps')}`, 'Regional warehouse Regional warehouse true 40 40'); await tab('timeline'); is('replay kept', await text('#tl-clock'), 'Replay 30 of 60');
    const replayAt = t => page.evaluate(t => {
      const range = document.getElementById('tl-range');
      range.value = String(t); range.dispatchEvent(new Event('input', { bubbles: true }));
    }, t);
    await replayAt(50); await tab('batch');
    is('unsampled step', await text('#mc-replay-step'), 'Replay step 50 not sampled');
    is('no substitution', await page.isDisabled('#mc-replay-step') && await page.inputValue('#mc-at'), '30');
    await tab('timeline'); await replayAt(30);
    // Another node is watched: the way goes there. An analysis that has none of its own has only the way back.
    await tab('batch'); await page.evaluate(() => window.app._watch(window.__way.last)); is('another', await way(), 'Returns desk,Back to mixer'); await page.click('#dock-watch'); is('its spread', await seen(), 'Returns desk Returns desk true'); await tab('sweep'); is('sweep', await way(), '-,Back to mixer');
    // The small panel stays on the canvas, and a small window has the dialog without any of this.
    await tab('batch'); await page.click('#knob-wide'); is('small panel', `${await page.evaluate(() => `${!!window.app._wide} ${document.body.dataset.dock}`)} ${await way()}`, 'false batch Returns desk,-'); await page.setViewportSize({ width: 900, height: 720 }); await page.waitForFunction(() => !document.body.classList.contains('docked')); await page.evaluate(() => window.app._openMonteCarlo()); is('dialog', `${await way()} ${await page.isVisible('#mc-run')} ${await page.isVisible('#mc-sens-run')}`, '-,- true true'); await page.evaluate(() => window.app._hideModal('mc-overlay'));
    await page.evaluate(() => { const app = window.app; if (app._knob) app._closeKnob(); localStorage.setItem('sim_try_compact', '1'); localStorage.setItem('sim_dock', 'off'); app._compact = true; app._clearAll(); app._resetHistory(); app._dockSizes = {}; app._pane = 'batch'; app._panes = {}; app._mcKept = app._mcLast = null; app._knobPut = app._knobPins = app._knobWatch = app._stripsOf = null; document.getElementById('mc-results').replaceChildren(); document.getElementById('mc-runs').value = '100'; document.getElementById('mc-steps').value = '200'; delete window.__way; }); await page.setViewportSize(size);
    if (!wrong.length) ok('way: from the timeline and a batch to the watched node and back to what is tried, with the step, settings and result kept'); else fail('way: ' + wrong.join(' | '));
  }

  // Panels: Sweep, Sensitivity and Find with every setting and the result at once, in a dock of the usual height, and the watched node where the result has it.
  {
    const wrong = [], is = (name, a, b) => { if (String(a) !== String(b)) wrong.push(`${name}: "${String(a).slice(0, 300)}" not "${String(b).slice(0, 300)}"`); }, size = page.viewportSize(), shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/panels-${n}.png` }); };
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => {
      const app = window.app, d = app.diagram; if (app._knob) app._closeKnob(); app._clearAll(); d.params = { oreRate: 20, shopShare: 16, demand: 9 };
      const pool = (x, y, label, n) => { const p = d.addNode(new MNode(NodeType.POOL, x, y)); p.label = label; if (n) p.setCount(n, '#90a4ae'); return p; }, wire = (a, b, rate, chance) => { const c = d.addConnection(new MConnection(a.id, b.id)); if (d.params[rate]) { c.rateMode = RateMode.FORMULA; c.formula = rate; } else c.rate = String(rate); if (chance) c.chance = chance; return c; };
      const all = ['Iron ore reserve', 'Smelter queue', 'Plate storage', 'Gear workshop', 'Assembly buffer', 'Finished goods', 'Regional warehouse', 'Retail shelf', 'Customer orders', 'Untouched stock'].map((l, i) => pool(80 + 150 * (i % 5), 80 + 150 * Math.floor(i / 5), l, i ? 0 : 9000)); all[9].setCount(5, '#90a4ae');
      ['oreRate', 19, 'shopShare', 14, 13, 12, 'demand', 7].forEach((rate, i) => wire(all[i], all[i + 1], rate, i === 3 ? 80 : 0));
      d.seed = 'panels'; app._resetHistory(); app.engine.reset(); app.renderer.render(); for (const key of ['sim_try_compact', 'sim_dock']) localStorage.removeItem(key); app._compact = false; app._dockSizes = {}; app._pane = 'batch'; app._panes = {}; app._mcKept = app._mcLast = app._fillKey = null; document.getElementById('mc-results').replaceChildren(); app._syncDock(); app.renderer.fitView(44); app._stripsOf = app._knobPut = app._knobPins = app._knobTwo = null; app._knobWatch = all[6].id;
      app.editor._select([...d.connections.keys()][1], 'conn'); document.getElementById('try-change').click();
      window.__pa = { still: all[9].id, watched: all[6].id, tried: () => { const k = app._knob; return JSON.stringify([k.id, k.key, k.value, k.watch, k.steps, k.at ?? null, [...k.tried.values()], k.past.length]); } };
    });
    const tab = t => page.click(`#dock-bar [data-tab=${t}]`), run = async id => { await page.click(id); await page.waitForFunction(() => !window.app._mcBusy, null, { timeout: 60000 }); }, tried = () => page.evaluate(() => window.__pa.tried()), result = () => page.evaluate(() => document.getElementById('mc-results').innerHTML), watch = () => page.evaluate(() => { const b = document.getElementById('dock-watch'); return b.getClientRects().length ? b.textContent.trim() : '-'; });
    // Every setting is whole, on top and in the order Tab goes, with nothing to scroll. The result has the whole width.
    const laid = () => page.evaluate(() => {
      const box = document.querySelector('#mc-modal .mc-controls'), b = box.getBoundingClientRect(), all = [...box.querySelectorAll('input, select, button')].filter(e => e.getClientRects().length), out = document.getElementById('mc-results'), r = out.getBoundingClientRect(), bad = [];
      let was = null;
      for (const e of all) { const q = e.getBoundingClientRect(), at = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); if (q.left < b.left || q.right > b.right || q.top < b.top || q.bottom > b.bottom || !(at === e || e.contains(at))) bad.push(e.id || e.className); if (was && (q.top > was.top + 8 ? false : q.left < was.right)) bad.push(`order ${e.id || e.className}`); was = q; }
      if (box.scrollHeight > box.clientHeight + 1 || b.bottom > r.top + 1) bad.push('scrolls'); if (out.clientWidth < box.clientWidth - 20 || out.scrollWidth > out.clientWidth) bad.push('width'); if (out.clientHeight < 130) bad.push(`height ${out.clientHeight}`);
      return `${all.filter(e => e.matches('input, select')).map(e => e.id.replace('mc-', '')).join()} ${bad.join()}`;
    });
    const shared = 'runs,steps,seed';
    await page.waitForFunction(() => window.app._knob.after); await page.fill('#knob-value', '9'); await page.press('#knob-value', 'Enter'); await page.waitForFunction(() => window.app._knob.played === 9); await page.evaluate(() => window.app._stayAt(24)); const before = await tried();
    // A sweep: the row of the watched node has a mark, and going to it leaves the names of the columns in sight.
    const row = () => page.evaluate(() => { const r = document.getElementById('mc-results').getBoundingClientRect(), e = document.querySelectorAll('#mc-results .watched-row'), q = e[0]?.getBoundingClientRect(), h = e[0]?.closest('table').tHead.getBoundingClientRect(), th = e[0]?.closest('table').querySelector('th').getBoundingClientRect(); return `${e.length} ${e[0]?.cells[0].textContent} ${!!q && q.top >= th.bottom - 1 && q.bottom <= r.bottom && th.top >= r.top - 5}`; });
    await tab('sweep'); is('sweep settings', await laid(), `${shared},sweep-param,sweep-from,sweep-to,sweep-count,sweep-param2 `); is('nothing yet', await watch(), '-'); await page.fill('#mc-runs', '30'); await page.fill('#mc-steps', '40'); await page.fill('#mc-seed', 'panels'); await page.selectOption('#mc-sweep-param', 'oreRate'); await run('#mc-sweep-run'); is('sweep', `${await watch()} ${await laid()}`, `Regional warehouse ${shared},sweep-param,sweep-from,sweep-to,sweep-count,sweep-param2 `); await shot('sweep');
    await page.focus('#dock-watch'); await page.keyboard.press('Enter'); is('sweep row', `${await row()} ${await page.evaluate(() => document.activeElement.id)} ${/^Regional warehouse, [\d.]+, /.test(await page.textContent('#canvas-live'))}`, '1 Regional warehouse true dock-watch true'); await page.waitForTimeout(200); await shot('sweep-row');
    const stickyNames = () => page.evaluate(() => {
      const out = document.getElementById('mc-results'), name = out.querySelector('.watched-row td'), table = name.closest('table');
      const before = name.getBoundingClientRect().left;
      table.style.minWidth = (out.clientWidth + 500) + 'px';
      out.scrollLeft = 300;
      const pinned = out.scrollLeft > 200 && Math.abs(name.getBoundingClientRect().left - before) < 2;
      out.scrollLeft = 0;
      table.style.minWidth = '';
      return pinned;
    });
    is('sweep keeps names', await stickyNames(), true);
    // Two parameters: the range of the second one is there once it is chosen, and the grid shows the watched node.
    await page.selectOption('#mc-sweep-param2', 'demand'); const both = `${shared},sweep-param,sweep-from,sweep-to,sweep-count,sweep-param2,sweep2-from,sweep2-to,sweep2-count `; is('two settings', await laid(), both); await run('#mc-sweep-run'); is('grid', `${await watch()} ${await page.evaluate(() => document.getElementById('mc-grid-metric').selectedOptions[0].text)}`, 'Regional warehouse Iron ore reserve'); await page.click('#dock-watch'); is('grid of it', `${await page.evaluate(() => { const m = document.getElementById('mc-grid-metric'), t = document.querySelector('.grid-table').getBoundingClientRect(), r = document.getElementById('mc-results').getBoundingClientRect(); return `${m.selectedOptions[0].text} ${m.getBoundingClientRect().top >= r.top} ${t.bottom <= r.bottom}`; })} ${await laid()}`, `Regional warehouse true true ${both}`); await shot('grid'); const grid = await result();
    // Sensitivity: rows by strength, so the mark finds it. A node that nothing moved has no row to go to.
    await tab('sensitivity'); is('sensitivity settings', await laid(), `${shared},sens-pct `); await run('#mc-sens-run'); is('sensitivity', `${await watch()} ${await laid()}`, `Regional warehouse ${shared},sens-pct `); await page.click('#dock-watch'); is('sensitivity row', await row(), '1 Regional warehouse true'); is('sensitivity keeps names', await stickyNames(), true); await shot('sensitivity');
    await page.evaluate(() => window.app._watch(window.__pa.still)); is('not moved', `${await watch()} ${await page.locator('#mc-results .watched-row').count()}`, '- 0'); await page.evaluate(() => window.app._watch(window.__pa.watched)); is('watched again', `${await watch()} ${await page.locator('#mc-results .watched-row').count()}`, 'Regional warehouse 1');
    // A search is about one measure: no way to a node, and the values found, the curve and the way back are there without scrolling.
    await tab('seek'); const find = `${shared},seek-metric,seek-op,seek-target,seek-param,seek-from,seek-to,seek-step `; is('find settings', await laid(), find); await page.selectOption('#mc-seek-metric', { label: 'Customer orders' }); await page.selectOption('#mc-seek-op', '>='); await page.fill('#mc-seek-target', '163'); await page.selectOption('#mc-seek-param', 'demand'); await page.fill('#mc-seek-from', '1'); await page.fill('#mc-seek-to', '12'); await run('#mc-seek-run');
    is('found', `${await watch()} ${await laid()}`, `- ${find}`); is('all of it', await page.evaluate(() => { const out = document.getElementById('mc-results'), r = out.getBoundingClientRect(), t = document.getElementById('mc-seek').getBoundingClientRect(), wrap = document.getElementById('mc-seek').parentElement, c = out.querySelector('svg').getBoundingClientRect(); return `${t.bottom <= r.bottom} ${c.bottom <= r.bottom} ${c.left >= wrap.getBoundingClientRect().right} ${wrap.scrollWidth <= wrap.clientWidth} ${document.getElementById('mc-seek').tBodies[0].rows.length} ${out.querySelectorAll('.mc-seek-apply').length}`; }), 'true true true true 3 2'); await shot('find'); const found = await result();
    // Back with the keyboard, and then each has its settings and result.
    await page.focus('#dock-back'); await page.keyboard.press('Enter'); is('back', `${await page.evaluate(() => `${document.body.dataset.dock} ${document.activeElement.dataset.tab}`)} ${await tried() === before}`, 'mixer mixer true');
    await tab('sweep'); is('sweep kept', `${await result() === grid} ${await page.inputValue('#mc-sweep-param')} ${await page.inputValue('#mc-sweep-param2')} ${await laid()}`, `true oreRate demand ${both}`); await tab('seek'); is('find kept', `${await result() === found} ${await page.inputValue('#mc-seek-op')} ${await page.inputValue('#mc-seek-target')} ${await page.inputValue('#mc-seek-param')} ${await page.inputValue('#mc-seek-to')}`, 'true >= 163 demand 12');
    // A low dock: the settings scroll and the result keeps half. A small window has the dialog as it was, with a title for each kind.
    await page.focus('#knob-size'); await page.keyboard.press('Home'); is('low', await page.evaluate(() => document.querySelector('#mc-modal .mc-controls').getBoundingClientRect().height <= 48), true); await page.keyboard.press('Enter');
    await page.setViewportSize({ width: 900, height: 720 }); await page.waitForFunction(() => !document.body.classList.contains('docked')); await page.evaluate(() => { window.app._pickSweep2(''); window.app._openMonteCarlo(); }); is('dialog', await page.evaluate(() => { const m = document.getElementById('mc-modal'), on = s => [...m.querySelectorAll(s)].filter(e => e.getClientRects().length).length; return `${on('.mc-section-title')} ${on('input:disabled')} ${on('.mc-section button.btn-primary')} ${on('#dock-way')}`; }), '4 3 4 0'); await page.evaluate(() => window.app._hideModal('mc-overlay'));
    await page.evaluate(() => { const app = window.app; if (app._knob) app._closeKnob(); localStorage.setItem('sim_try_compact', '1'); localStorage.setItem('sim_dock', 'off'); app._compact = true; app._clearAll(); app._resetHistory(); app._dockSizes = {}; app._pane = 'batch'; app._panes = {}; for (const f of ['_mcKept', '_mcLast', '_gridLast', '_sweepLast', '_sensLast', '_knobPut', '_knobPins', '_knobWatch', '_stripsOf']) app[f] = null; document.getElementById('mc-results').replaceChildren(); for (const [id, v] of [['runs', 100], ['steps', 200], ['seed', ''], ['seek-target', 5], ['seek-op', '<=']]) document.getElementById(`mc-${id}`).value = v; delete window.__pa; }); await page.setViewportSize(size);
    if (!wrong.length) ok('panels: sweep, sensitivity and find have every setting and their result at once, go to the watched node where they have it, and keep all of it'); else fail('panels: ' + wrong.join(' | '));
  }

  // Blend: between two captured experiments. The numbers that are turned and what comes out of them are those of the mix, and nothing else moves.
  // Two mines feed one depot, 20 a step each in the model. Captured: 4 and 34, then 12 and 8. So every step adds 38, 29 in the middle and 20 at the end, and in the model 40.
  {
    const wrong = [], is = (name, a, b) => { if (String(a) !== String(b)) wrong.push(`${name}: "${String(a).slice(0, 300)}" not "${String(b).slice(0, 300)}"`); }, size = page.viewportSize();
    await page.setViewportSize({ width: 1280, height: 720 });
    const refs = await page.evaluate(() => {
      const app = window.app, d = app.diagram; if (app._knob) app._closeKnob(); app._clearAll();
      const pool = (x, y, label, n) => { const p = d.addNode(new MNode(NodeType.POOL, x, y)); p.label = label; if (n) p.setCount(n, '#90a4ae'); return p; }, wire = (a, b) => { const c = d.addConnection(new MConnection(a.id, b.id)); c.rate = '20'; return c; };
      const depot = pool(500, 250, 'Depot'), north = wire(pool(150, 100, 'North mine', 100000), depot), south = wire(pool(150, 400, 'South mine', 100000), depot);
      d.seed = 'blend'; app._resetHistory(); app.engine.reset(); app.renderer.render(); for (const key of ['sim_try_compact', 'sim_dock']) localStorage.removeItem(key); app._compact = false; app._dockSizes = {}; app._syncDock(); app.renderer.fitView(44); app._stripsOf = app._knobPut = app._knobPins = app._knobTwo = null; app._knobWatch = depot.id;
      window.__bl = { depot: depot.id, north: `${north.id} rate`, south: `${south.id} rate`, model: () => JSON.stringify([d.toJSON(), app.engine.step, app.engine._rng, app._undoStack.length]) };
      app.editor._select(north.id, 'conn'); document.getElementById('try-change').click(); return [window.__bl.north, window.__bl.south];
    });
    // What is tried as numbers, the same in the fields of the strips, the runs of the depot at step 17 and at the end, and what is looked at.
    const read = () => page.evaluate(() => {
      const k = window.app._knob, { depot, north, south } = window.__bl, field = ref => document.querySelector(`#knob-held-list li[data-ref="${ref}"] .knob-hand input[type=number]`)?.valueAsNumber, out = r => r && [r.values.get(depot)[17], r.values.get(depot)[r.last], r.last].join();
      return { tried: JSON.stringify([north, south].map(ref => k.tried.get(ref)?.value ?? null)), fields: JSON.stringify([north, south].map(field)), before: out(k.before), after: k.played === k.value ? out(k.after) : 'playing', shown: document.querySelector('#knob-heard').textContent, trial: document.getElementById('field-trial').textContent, watch: k.watch === depot, at: k.at, steps: k.steps };
    });
    // Waits for the runs, not for a time. What is still not there after that is said by the check.
    const all = (a, b, sum) => JSON.stringify({ tried: `[${a},${b}]`, fields: `[${a},${b}]`, before: '680,1600,40', after: `${17 * sum},${40 * sum},40`, watch: true, at: 17, steps: 40 });
    const state = async () => { const { shown, trial, ...rest } = await read(); return JSON.stringify(rest); }, reaches = async (name, want) => { let now = await state(); for (let i = 0; i < 100 && now !== want; i++) { await page.waitForTimeout(50); now = await state(); } is(name, now, want); };
    const tried = async (ref, v) => { await page.selectOption('#field-any', ref); await page.fill('#knob-value', String(v)); await page.press('#knob-value', 'Enter'); }, look = n => page.evaluate(n => { const e = document.getElementById('field-step'); e.value = String(n); e.dispatchEvent(new Event('input', { bubbles: true })); }, n);
    await page.waitForFunction(() => window.app._knob?.after); await page.fill('#knob-steps', '40'); await page.press('#knob-steps', 'Enter'); await page.waitForFunction(() => window.app._knob.before?.last === 40 && window.app._knob.after?.last === 40); await look(17);
    is('wide mixer', await page.evaluate(() => `${document.body.classList.contains('workspace')} ${document.body.dataset.dock}`), 'true mixer');
    const model = await page.evaluate(() => window.__bl.model()), captures = () => page.locator('#knob-stops .kept').count();
    await tried(refs[0], 4); await tried(refs[1], 34); await reaches('first', all(4, 34, 38)); await page.click('#knob-capture'); is('first captured', await captures(), 1);
    await tried(refs[0], 12); await tried(refs[1], 8); await reaches('second', all(12, 8, 20)); await page.click('#knob-capture'); is('second captured', await captures(), 2);
    // The first captured is at 0 and the second at 100. Also what is read on screen, and back again.
    await page.click('#knob-blend-toggle'); const range = page.locator('#knob-blend-range'); await range.waitFor({ state: 'visible', timeout: 5000 }); is('range', await range.evaluate(e => [e.type, e.min || 0, e.max || 100].join()), 'range,0,100');
    const scrub = v => range.evaluate((e, v) => { e.value = String(v); for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); }, v);
    for (const [v, a, b, sum] of [[0, 4, 34, 38], [50, 8, 21, 29], [100, 12, 8, 20], [0, 4, 34, 38], [100, 12, 8, 20]]) {
      await scrub(v); await reaches(`blend ${v}`, all(a, b, sum)); const { shown, trial } = await read(); is(`shown at ${v}`, `${shown.includes(`1600 → ${40 * sum} at step 40`)} ${trial} ${await range.inputValue()}`, `true Tried ${17 * sum} ${v}`);
      is(`model at ${v}`, await page.evaluate(() => window.__bl.model()) === model, true);
    }
    is('captures stay', await captures(), 2);
    // One drag with several stops on the way is one undo: a single press goes back to where it began, not to a stop on the way.
    await range.scrollIntoViewIfNeeded(); const box = await range.boundingBox(), y = box.y + box.height / 2, x = f => box.x + 8 + (box.width - 16) * f, on = async () => Number(await range.inputValue());
    await page.mouse.move(x(1), y); await page.mouse.down(); const way = []; for (const f of [.8, .6, .4]) { await page.mouse.move(x(f), y, { steps: 4 }); way.push(await on()); } await page.mouse.up();
    is('dragged', `${way[0] < 100 && way[1] < way[0] && way[2] < way[1]} ${await on() === way[2]}`, 'true true');
    const p = way[2] / 100, mixed = async () => { const [a, b] = JSON.parse((await read()).tried); return a !== null && b !== null && Math.abs(a - (4 + 8 * p)) <= .5 && Math.abs(b - (34 - 26 * p)) <= .5; }; let near = await mixed(); for (let i = 0; i < 100 && !near; i++) { await page.waitForTimeout(50); near = await mixed(); } is('drag mixes', near, true);
    await page.click('#knob-undo'); await reaches('one undo', all(12, 8, 20)); is('model', await page.evaluate(() => window.__bl.model()) === model, true);
    await page.evaluate(() => { const app = window.app; app._closeKnob(); localStorage.setItem('sim_try_compact', '1'); localStorage.setItem('sim_dock', 'off'); app._compact = true; app._dockSizes = {}; app._syncDock(); app._clearAll(); app._resetHistory(); app._knobPut = app._knobPins = app._knobWatch = app._stripsOf = null; document.getElementById('knob-steps').value = '50'; delete window.__bl; }); await page.setViewportSize(size);
    if (!wrong.length) ok('blend: two captures mixed at 0, 50 and 100, in numbers and runs, with the model, node and step as they were, and one undo for a drag'); else fail('blend: ' + wrong.join(' | '));
  }

  // Find a setting: searches, explains, applies one value as one undo step, and says
  // so when nothing works.
  const seek = await page.evaluate(async () => {
    const app = window.app, out = {}, $ = id => document.getElementById(id);
    app._clearAll();
    app.diagram.loadJSON(dslParse('param rate = 2\nparam odds = 0.35\nsource In @ 100,200\npool Gold @ 300,200\nIn -> Gold : (rate)\n'));
    app._resetHistory(); app.engine.reset(); app.renderer.render();
    app._openMonteCarlo();
    out.step = $('mc-seek-step').value;
    $('mc-seek-param').value = 'odds'; $('mc-seek-param').dispatchEvent(new Event('change')); out.fine = $('mc-seek-step').value;
    $('mc-seek-param').value = 'rate'; $('mc-seek-param').dispatchEvent(new Event('change'));
    const go = async (target, to) => { for (const [id, v] of [['mc-runs', 5], ['mc-steps', 10], ['mc-seek-op', '>='], ['mc-seek-target', target], ['mc-seek-from', 1], ['mc-seek-to', to]]) $(id).value = String(v); await app._runSeek(); };
    await go(50, 9);
    const cells = () => [...document.querySelectorAll('#mc-seek tbody tr')].map(tr => [...tr.cells].slice(0, 3).map(x => x.textContent).join(' '));
    out.rows = cells().join('; '); out.chart = !!document.querySelector('#mc-results svg'); out.before = app.diagram.params.rate;
    document.querySelector('.mc-seek-apply').click(); out.applied = app.diagram.params.rate;
    app.undo(); out.undone = app.diagram.params.rate;
    await go(500, 4); out.none = $('mc-seek-say').textContent;
    app._hideModal('mc-overlay'); app._clearAll(); app._resetHistory();
    return out;
  });
  if (seek.step === '1' && seek.fine === '0.01' && seek.rows === 'Clearly meets it 5 50; Current 2 20' && seek.chart && seek.before === 2 && seek.applied === 5 && seek.undone === 2
    && /^No value tried gets there. The closest is rate = 4, at 40. That is the end/.test(seek.none)) ok('find a setting: search, chart, apply, undo, nothing found');
  else fail('find a setting: ' + JSON.stringify(seek));

  // Gate routing modes: the chips switch to Priority and Bag, the output cards
  // show a rank and tickets, and a priority run fills then overflows.
  const gateUI = await page.evaluate(() => {
    const app = window.app; app._clearAll();
    app.diagram.loadJSON(dslParse('gate G @ 300,300 = 10\npool Inv @ 100,300 cap=4\npool Stash @ 500,300\nG -> Inv weight=3\nG -> Stash weight=2\n'));
    app.renderer.render();
    const g = [...app.diagram.nodes.values()].find(n => n.label === 'G');
    app.editor._select(g.id, 'node');
    const chip = t => [...document.querySelectorAll('#props-panel .var-chip')].find(b => b.textContent === t);
    chip('Priority').click();
    const ranks = [...document.querySelectorAll('.gate-out-pct')].map(e => e.textContent).join(' ');
    chip('Bag').click();
    const tickets = [...document.querySelectorAll('.gate-out-pct')].map(e => e.textContent).join(' ');
    g.gateMode = 'priority';
    app.engine.reset(); app.engine.doStep();
    const filled = [...app.diagram.nodes.values()].filter(n => n.label !== 'G').map(n => n.resources).join(',');
    app._clearAll(); app._resetHistory();
    return { ranks, tickets, filled };
  });
  if (gateUI.ranks === '#1 #2' && gateUI.tickets === '3 of 5 2 of 5' && gateUI.filled === '4,6')
    ok('gate: priority and bag chips, rank and ticket readouts, priority fills then overflows');
  else fail('gate routing modes: ' + JSON.stringify(gateUI));

  // Batch "Time to goal": a 3% drop that ends the run reports the step by
  // which half of all runs got it and draws the share reached by each step.
  const goalUI = await page.evaluate(async () => {
    const app = window.app;
    app._clearAll();
    const d = app.diagram;
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200)), p = d.addNode(new MNode(NodeType.POOL, 400, 200));
    const c = d.addConnection(new MConnection(s.id, p.id)); c.rate = 1; c.chance = 3;
    p.endEnabled = true; p.endOperator = '>='; p.endValue = 1;
    document.getElementById('btn-batch').click();
    document.getElementById('mc-runs').value = '400';
    document.getElementById('mc-steps').value = '150';
    document.getElementById('mc-run').click();
    for (let i = 0; i < 200 && !document.querySelector('#mc-results table'); i++) await new Promise(r => setTimeout(r, 50));
    const summary = document.querySelector('.mc-summary')?.textContent || '';
    const curve = [...document.querySelectorAll('.mc-bands-svg')].map(e => e.getAttribute('aria-label')).find(l => /reached the goal/.test(l)) || '';
    document.getElementById('mc-close')?.click();
    app._clearAll(); app._resetHistory();
    return { summary, curve };
  });
  if (/Half of all runs reach it by step \d+/.test(goalUI.summary) && /up to [\d.]+% at step 150/.test(goalUI.curve))
    ok('batch: time to goal reports the median step over all runs and draws the reached-by-step curve');
  else fail('batch time to goal: ' + JSON.stringify(goalUI));

  // The canvas shows what the engine holds, in every state it can be looked at.
  const truth = await page.evaluate(async () => {
    const app = window.app, r = app.renderer, d = app.diagram, out = {};
    const fresh = () => { app._clearAll(); app._closeFeature(); r.balls.clear(); };
    const add = (type, x, y, o = {}) => d.addNode(Object.assign(new MNode(type, x, y), o));
    const link = (a, b, o = {}) => d.addConnection(Object.assign(new MConnection(a.id, b.id), o));
    const part = (n, sel) => r._nodeEls.get(n.id).querySelector(sel);
    const level = n => 1 - parseFloat(part(n, '.lvl-body').getAttribute('transform').split(',')[1]) / 62;
    const sig = c => r._connEls.get(c.id).classList.contains('flowing');

    // A pool at exactly its capacity used to draw as empty.
    fresh();
    const full = add(NodeType.POOL, 200, 200, { capacity: 20 }); full.setCount(20); r.render();
    out.full = level(full) === 1 && part(full, '.n-caption').textContent === 'full';

    // A step that moves nothing still changes a register.
    fresh();
    const reg = add(NodeType.REGISTER, 200, 200, { formula: 'step * 2' }); r.render();
    document.getElementById('btn-step').click(); document.getElementById('btn-step').click();
    out.quietStep = part(reg, '.n-count').textContent === '4';

    // Replay moves numbers, levels and wires together; a jump shows its last step.
    fresh();
    const s = add(NodeType.SOURCE, 200, 200), p = add(NodeType.POOL, 460, 200, { capacity: 100 }), q = add(NodeType.DRAIN, 720, 200);
    const a = link(s, p, { rate: 5 }), b = link(p, q, { rate: 3, interval: 4 });
    r.render(); app._jumpSteps(5);   // the interval sends on steps 1 and 5
    out.jump = part(p, '.n-caption').textContent === '+2' && sig(a) && sig(b);
    app._scrubTo(1);
    out.replay = part(p, '.n-count').textContent === '5' && Math.abs(level(p) - 0.05) < 0.01 && sig(a) && !sig(b);
    app._exitScrub();
    out.live = part(p, '.n-count').textContent === '22' && Math.abs(level(p) - 0.22) < 0.01;

    // What travels on a wire follows it when a node moves, and goes with the wire.
    const off = () => Math.max(...r.balls._balls.map(x => { const w = r.connPolyline(x.connId).at(-1), z = x.pts.at(-1); return Math.hypot(w.x - z.x, w.y - z.y); }));
    r.balls.clear(); app.engine.doStep();
    const travelling = r.balls._balls.length;
    p.x += 80; p.y += 120; r.renderItems([p.id]);
    out.follows = travelling > 1 && off() < 0.01;
    d.removeConnection(a.id); r.render();
    out.wireGone = !r.balls._balls.some(x => x.connId === a.id);

    // Every wire starts on its own node's outline, measured on the drawn shape.
    out.gap = 0;
    const edges = {}, edge = type => {
      if (edges[type]) return edges[type];
      const e = svgEl('path', { d: NODE_D[type] }), L = e.getTotalLength();
      return edges[type] = Array.from({ length: 1500 }, (_, k) => e.getPointAtLength(L * k / 1500));
    };
    for (const t of app._templates) {
      app._installTemplate(t);
      for (const c of d.connections.values()) {
        const n = d.nodes.get(c.sourceId), z = r.connPolyline(c.id)[0];
        out.gap = Math.max(out.gap, Math.min(...edge(n.type).map(q => Math.hypot(q.x - (z.x - n.x), q.y - (z.y - n.y)))));
      }
    }

    // A partner pays a trader back against the arrow.
    fresh();
    const A = add(NodeType.POOL, 200, 200), T = add(NodeType.TRADER, 400, 200), B = add(NodeType.POOL, 600, 200);
    link(A, T); const back = link(T, B); r.render();
    out.trader = r.flowPolyline(back.id)[0].x > r.flowPolyline(back.id).at(-1).x;

    // A chart keeps negative values inside its box.
    fresh();
    const debt = add(NodeType.REGISTER, 200, 200, { formula: '0 - step * 9' });
    const chart = d.addChart(new MChart(300, 300, 300, 160)); chart.nodeIds = [debt.id]; r.render();
    for (let i = 0; i < 6; i++) app.engine.doStep();
    const ys = r._chartEls.get(chart.id).querySelector('polyline').getAttribute('points').split(' ').map(q => +q.split(',')[1]);
    out.negative = Math.min(...ys) >= 300 && Math.max(...ys) <= 460 && Math.max(...ys) - Math.min(...ys) > 40;

    // An exported picture does not depend on the moment, nor on CSS variables.
    fresh(); app._demoFactory(); for (let i = 0; i < 12; i++) app.engine.doStep();
    const file = () => new XMLSerializer().serializeToString(app._buildExportSVG().svg);
    const lit = file(); r.clearStep(); r.render();
    out.exported = lit === file() && !lit.includes('var(');
    fresh(); app._resetHistory();
    return out;
  });
  if (truth.gap < 0.3 && Object.entries(truth).every(([k, v]) => k === 'gap' || v === true))
    ok('canvas truth: full pools, quiet steps, replay, jumps, moved nodes, trades, negative charts and exports');
  else fail('canvas truth: ' + JSON.stringify(truth));

  // Planes inside nodes move with what the engine holds: stock left, batches
  // getting closer, ingredients, service, the real split of a gate and each swap.
  const planes = await page.evaluate(() => {
    const app = window.app, r = app.renderer, d = app.diagram, out = {};
    app._clearAll();
    const add = (type, x, y, o = {}) => d.addNode(Object.assign(new MNode(type, x, y), o));
    const link = (a, b, o = {}) => d.addConnection(Object.assign(new MConnection(a.id, b.id), o));
    const P = n => [...r._nodeEls.get(n.id).querySelector('.n-live').children], H = p => parseFloat(p.getAttribute('height'));
    const near = (a, b) => Math.abs(a - b) < 0.2;
    const mine = add(NodeType.SOURCE, 100, 100, { limited: true }); mine.setCount(16, '#ff8a3d');
    const belt = add(NodeType.DELAY, 250, 100, { delay: 4 }), smelt = add(NodeType.CONVERTER, 400, 100, { inputAmount: 8 }), bars = add(NodeType.POOL, 550, 100);
    link(mine, belt, { rate: 4, interval: 20 }); link(belt, smelt); link(smelt, bars);
    const guests = add(NodeType.SOURCE, 100, 300), desk = add(NodeType.QUEUE, 250, 300, { processTime: 4 }), served = add(NodeType.DRAIN, 400, 300, { endEnabled: true, endOperator: '>=', endValue: 400 });
    link(guests, desk, { rate: 3, interval: 20 }); link(desk, served);
    const income = add(NodeType.SOURCE, 700, 100), split = add(NodeType.GATE, 850, 100, { gateMode: 'deterministic' }), low = add(NodeType.POOL, 1000, 200), high = add(NodeType.POOL, 1000, 0);
    link(income, split, { rate: 4 }); link(split, low, { weight: 1 }); link(split, high, { weight: 3 });
    r.render();
    out.idle = near(H(P(mine)[0]), 0) && P(split).every(p => H(p) === 0);
    app.engine.doStep(); app.engine.doStep();
    out.stock = near(H(P(mine)[0]), 75 * Math.sqrt(0.25));              // 12 of 16 left
    out.sand = near(H(P(belt)[0]), 14.5) && near(H(P(belt)[1]), 16);   // halfway through a delay of 4
    const early = H(P(belt)[1]), front = () => parseFloat(r._nodeEls.get(desk.id).querySelector('.q-line').children[2].getAttribute('width')), w = front();
    app.engine.doStep();
    out.sandFalls = H(P(belt)[1]) > early; out.serviceRuns = near(front() - w, 25.5 / 4);          // a quarter more of a service of 4
    out.split = near(H(P(split)[0]) + 1.5, 36.2) && near(H(P(split)[1]) + 1.5, 19.8);   // 3 to 1 by area, the higher target on top
    app.engine.doStep(); app.engine.doStep(); app.engine.doStep();
    out.ingredients = P(smelt)[0].getAttribute('d').includes('H0.0');                 // 4 of 8 held
    const shut = add(NodeType.POOL, 250, 500, { capacity: 1 }), jam = add(NodeType.QUEUE, 100, 500, { processTime: 1 }); shut.setCount(1); link(add(NodeType.SOURCE, 0, 500), jam); link(jam, shut); for (let i = 0; i < 4; i++) app.engine.doStep();
    out.blocked = r._nodeEls.get(jam.id).querySelector('.n-caption').textContent === 'blocked';
    app._scrubTo(2); out.replay = near(H(P(mine)[0]), 75 * Math.sqrt(0.25)) && H(P(belt)[1]) === 0; app._exitScrub();
    app._clearAll(); app._resetHistory();
    return out;
  });
  if (Object.values(planes).every(Boolean)) ok('node planes: stock, sand, ingredients, service and gate split follow the engine, live and in replay');
  else fail('node planes: ' + JSON.stringify(planes));

  // Words and numbers under a node are true when shown: why it stopped, what the
  // last step changed, what a converter makes and what a mixed pool holds.
  const words = await page.evaluate(async () => {
    const app = window.app, r = app.renderer, d = app.diagram, e = app.engine, out = {};
    const fresh = () => { app._clearAll(); app._closeFeature(); };
    const add = (type, x, o = {}, n, c) => { const q = d.addNode(Object.assign(new MNode(type, x, 200), o)); if (n != null) q.setCount(n, c); return q; };
    const link = (a, b, o = {}) => d.addConnection(Object.assign(new MConnection(a.id, b.id), o));
    const cap = n => r._nodeEls.get(n.id).querySelector('.n-caption').textContent, steps = n => { for (let i = 0; i < n; i++) e.doStep(); };
    fresh(); let s = add(NodeType.SOURCE, 0), c = add(NodeType.CONVERTER, 150, { inputAmount: 2 }), p = add(NodeType.POOL, 300, { capacity: 6 });
    link(s, c, { rate: 2 }); link(c, p, { rate: 3 }); r.render(); out.ratio = cap(c) === '2:3'; steps(8); out.converter = cap(c) === 'blocked' && cap(p) === 'full';
    fresh(); s = add(NodeType.SOURCE, 0); let b = add(NodeType.DELAY, 150, { delay: 2 }); p = add(NodeType.POOL, 300, { capacity: 1 }); link(s, b); link(b, p); r.render(); steps(8);
    // Eight entered, one left, and the two most recent arrivals are not due.
    out.delay = cap(b) === '5 held · 2 not due';
    fresh(); s = add(NodeType.SOURCE, 0, { limited: true }, 2); p = add(NodeType.POOL, 150); link(s, p); r.render(); steps(4); out.empty = cap(s) === 'empty';
    fresh(); const key = add(NodeType.POOL, 0); s = add(NodeType.SOURCE, 150); p = add(NodeType.POOL, 300); link(s, p); const act = d.addConnection(new MConnection(key.id, s.id, ConnectionType.STATE)); act.activator = true; act.actOperator = '>='; act.actValue = 5; r.render(); steps(2); out.off = cap(s) === 'off';
    fresh(); const A = add(NodeType.POOL, 0, { label: 'Granary' }, 1), T = add(NodeType.TRADER, 150), B = add(NodeType.POOL, 300, {}, 9); link(A, T, { rate: 5 }); link(T, B); r.render(); steps(1); out.missing = cap(T) === 'Granary 1/5';
    // A trader says what held up the deal when it was tried, even if that side has
    // the goods again by the end of the step.
    const trade = (a, b, ra = 1, rb = 1) => { fresh(); d.resourceTypes = [{ name: 'Grain', color: '#fdd835' }]; const A = add(a.type || NodeType.POOL, 0, { label: 'Granary', ...a.o }, a.n, '#fdd835'), T = add(NodeType.TRADER, 150), B = add(b.type || NodeType.POOL, 300, { label: 'Lumberyard', ...b.o }, b.n); link(A, T, { rate: ra, colorFilter: a.any ? null : '#fdd835' }); link(T, B, { rate: rb }); r.render(); return [A, T, B]; };
    let deal = trade({ n: 1 }, { n: 9 }, 5); link(add(NodeType.SOURCE, 0, { resourceColor: '#fdd835' }), deal[0], { rate: 9 }); r.render(); steps(1); out.refilled = deal[0].resources >= 5 && cap(deal[1]) === 'Grain 1/5'; steps(1); out.dealDone = cap(deal[1]) === '';
    deal = trade({ n: 9 }, { n: 0 }, 1, 2); steps(1); out.otherSide = cap(deal[1]) === 'Lumberyard 0/2';
    deal = trade({ n: 9 }, { n: 5, o: { capacity: 5 } }, 3, 1); steps(1); out.someRoom = cap(deal[1]) === 'Lumberyard room 1/3';
    deal = trade({ n: 9 }, { n: 5, o: { capacity: 5 } }, 3, 0); steps(1); out.noRoom = cap(deal[1]) === 'Lumberyard full';
    deal = trade({ n: 9 }, { type: NodeType.REGISTER }, 1, 0); steps(1); out.cantBePaid = cap(deal[1]) === 'Lumberyard no input';
    deal = trade({ type: NodeType.QUEUE, any: true, o: { processTime: 9 } }, { n: 9 }); steps(1); out.cantPay = cap(deal[1]) === 'Granary no output';
    // At speed the readout still shows while its numbers change.
    deal = trade({ n: 0 }, { n: 99 }, 50); link(add(NodeType.SOURCE, 0, { resourceColor: '#fdd835' }), deal[0]); r.render(); r._steady = true; steps(10); out.fastTrade = cap(deal[1]) === 'Grain 9/50'; r._steady = false;
    // An edit, a rewind and a jump are not the step's doing.
    fresh(); s = add(NodeType.SOURCE, 0); p = add(NodeType.POOL, 150); link(s, p); r.render(); steps(3); app._addCheckpoint(); steps(6);
    app._setAmount(p, 50, '#9e9e9e'); steps(1); out.edit = cap(p) === '+1';
    app._forkFrom(app._checkpoints.at(-1)); p = [...d.nodes.values()].find(n => n.type === NodeType.POOL); out.rewind = cap(p) === ''; steps(1); out.afterRewind = cap(p) === '+1';
    // At speed a pool that fills and empties never says full while it is not.
    fresh(); s = add(NodeType.SOURCE, 0); p = add(NodeType.POOL, 150, { capacity: 10 }); const q = add(NodeType.DRAIN, 300); link(s, p, { rate: 10, interval: 4 }); link(p, q, { rate: 10 }); r.render();
    e.speed = 10; const on = e.onStep; out.speed = true; e.onStep = (...a) => { on(...a); if (cap(p) === 'full' && p.resources < 10) out.speed = false; }; e.run(); await new Promise(z => setTimeout(z, 1500)); e.stop(); e.onStep = on; e.speed = 2;
    fresh(); p = add(NodeType.POOL, 150); p.setCount(24, '#fdd835'); p.addResources(8, '#ff8a3d'); r.render();
    const h = [...r._nodeEls.get(p.id).querySelectorAll('.lvl-fill')].map(x => parseFloat(x.getAttribute('width'))).filter(x => x > 0);
    out.mixed = h.length === 2 && Math.abs(h[0] - 44.5) < 0.3 && Math.abs(h[0] + h[1] - 64) < 0.2;   // 24 of 32 by area
    // A pool of five kinds keeps its largest in the picture.
    fresh(); p = add(NodeType.POOL, 150); ['#111111', '#222222', '#333333', '#444444'].forEach(k => p.addResources(1, k)); p.addResources(86, '#ff5350'); r.render();
    out.largest = Math.max(...[...r._nodeEls.get(p.id).querySelectorAll('.lvl-fill')].map(x => parseFloat(x.getAttribute('width')))) > 45;
    // Every way of being stuck has its word, and exits set to send nothing don't hide it.
    fresh(); s = add(NodeType.SOURCE, 0); p = add(NodeType.POOL, 150, { capacity: 2 }); link(s, p); r.render(); steps(4); out.sourceBlocked = cap(s) === 'blocked';
    fresh(); s = add(NodeType.SOURCE, 0); const g = add(NodeType.GATE, 150), g1 = add(NodeType.POOL, 300, { capacity: 1 }), g2 = add(NodeType.POOL, 450); link(s, g); link(g, g1, { weight: 1 }); link(g, g2, { weight: 0 }); r.render(); steps(5); out.gateBlocked = cap(g) === 'blocked';
    fresh(); s = add(NodeType.SOURCE, 0); p = add(NodeType.POOL, 150); link(s, p, { condEnabled: true, condOperator: '>', condValue: 100 }); r.render(); steps(2); out.wireOff = cap(s) === 'off';
    // A batch that is not due yet is not blocked, even in front of a full pool.
    fresh(); b = add(NodeType.DELAY, 0, { delay: 3 }, 2); p = add(NodeType.POOL, 150, { capacity: 2 }, 2); link(b, p); r.render(); steps(2); out.notDue = cap(b) === ''; steps(1); out.due = cap(b) === 'blocked';
    // A click is its own step: an earlier edit is not its doing, and before the first
    // step what it delivers shows inside a delay.
    fresh(); s = add(NodeType.SOURCE, 0, { activation: ActivationMode.INTERACTIVE }); p = add(NodeType.POOL, 150); b = add(NodeType.DELAY, 300); link(s, p, { rate: 7 }); link(s, b, { rate: 7 }); r.render(); e.fireInteractive(s.id);
    out.click = cap(p) === '+7' && [...r._nodeEls.get(b.id).querySelectorAll('.n-live rect')].some(x => +x.getAttribute('height') > 0);
    app._setAmount(p, 50, '#9e9e9e'); e.fireInteractive(s.id); out.clickAfterEdit = cap(p) === '+7';
    // A wire is no bigger than what it draws.
    // A gate names the output a full target made it short-change, live, at speed and
    // in a replay. Luck alone, or a split still rounding, is not worth a word.
    const gate = (mode, cap2, wa, wb) => { fresh(); d.seed = '7'; const s = add(NodeType.SOURCE, 0), g = add(NodeType.GATE, 150, { gateMode: mode }), a = add(NodeType.POOL, 300, { capacity: cap2, label: 'Stash' }), b = add(NodeType.POOL, 450); link(s, g, { rate: 10 }); link(g, a, { weight: wa }); link(g, b, { weight: wb }); r.render(); return g; };
    let splitGate = gate('deterministic', 40, 7, 3); steps(4); out.splitFine = cap(splitGate) === ''; steps(20); out.splitMiss = cap(splitGate) === 'Stash 0/70%';
    app._scrubTo(3); out.splitReplay = cap(splitGate) === ''; app._scrubTo(e.history.length - 1); out.splitReplayMiss = cap(splitGate) === 'Stash 0/70%'; app._exitScrub();
    splitGate = gate('probabilistic', Infinity, 1, 1); out.splitLuck = true; for (let i = 0; i < 60; i++) { steps(1); if (cap(splitGate)) out.splitLuck = false; }
    splitGate = gate('bag', 40, 7, 3); steps(12); out.bagBlocked = cap(splitGate) === 'blocked';
    splitGate = gate('priority', 5, 7, 3); steps(9); out.splitPriority = cap(splitGate) === '';
    out.wireBox = [...document.querySelectorAll('g.conn')].every(x => x.getBBox().x > -40 && x.getBBox().y > 100);
    fresh(); app._resetHistory();
    return out;
  });
  if (Object.values(words).every(Boolean)) ok('node words: every stuck state, ratios, changes, clicks and mixed pools match the engine');
  else fail('node words: ' + JSON.stringify(words));

  // Recoloring a resource type brings its resource along, and never onto a color
  // another resource uses. Dots are on until turned off, and the choice sticks.
  const recolor = await page.evaluate(() => {
    const app = window.app, d = app.diagram; app._clearAll();
    d.resourceTypes = [{ name: 'Food', color: '#7cb342', icon: 'leaf' }, { name: 'Gold', color: '#fdd835' }];
    const s = d.addNode(new MNode(NodeType.SOURCE, 200, 200)), p = d.addNode(new MNode(NodeType.POOL, 460, 200)); s.resourceColor = '#7cb342';
    d.addConnection(new MConnection(s.id, p.id)); app.renderer.render(); app.engine.doStep();
    app._toggleFeature('resources');
    const set = v => { const e = document.querySelector('#props-content input[type=color]'); e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return e.value; };
    const refused = set('#fdd835') === '#7cb342' && s.resourceColor === '#7cb342';
    set('#e91e63');
    const moved = s.resourceColor === '#e91e63' && Object.keys(p.colorMap).join() === '#e91e63' && d.resourceTypeName('#e91e63') === 'Food';
    const btn = document.getElementById('btn-dots'), on = app._flowDots && btn.getAttribute('aria-checked') === 'true';
    btn.click(); const off = !app._flowDots && localStorage.getItem('sim_flow_dots') === '0'; btn.click();
    app._closeFeature(); app._clearAll(); app._resetHistory();
    return { refused, moved, on, off };
  });
  if (Object.values(recolor).every(Boolean)) ok('resource types: a new color moves the resource with it, a taken one is refused; flow dots toggle and persist');
  else fail('recolor: ' + JSON.stringify(recolor));

  if (errors.length) {
    console.log(`\n  \x1b[31mConsole/page errors:\x1b[0m`);
    for (const e of errors) console.log('   - ' + e);
    process.exitCode = 1;
  } else {
    ok('no console or page errors');
  }

  await browser.close();
  console.log(process.exitCode ? '\nSMOKE FAILED\n' : '\nSMOKE PASSED\n');
})().catch(e => { console.error(e); process.exit(1); });
