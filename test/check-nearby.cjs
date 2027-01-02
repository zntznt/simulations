'use strict';

const { setup } = require('./check-deliveries.cjs');

module.exports = async function checkNearby(page, assert) {
  await setup(page);
  const side = i => page.locator('.dia-side').nth(i);
  const field = (key,i=1) => side(i).locator('[data-dia="' + key + '"]');
  const pause = key => page.locator('[data-dia=pause-' + key + ']:visible');
  const near = key => field('near-' + key);
  const panel = near('panel'), open = field('nearby'), slide = field('slide');
  const cursor = i => field('delivery-step',i);
  const cell = (origin,offset) => panel.locator('button[data-origin="' + origin + '"][data-offset="' + offset + '"]');
  const settled = () => page.waitForSelector('[data-dia=pause-panel][aria-busy=false]');
  const sampled = () => page.waitForSelector('[data-dia=near-panel][aria-busy=false]:visible');
  const turn = async (el,key) => { await el.press(key); await settled(); };
  const snapshot = () => page.evaluate(() => {
    const s = app._comparisonView.session;
    return JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),SimRandom.getState(),
      app._undoStack,app._redoStack,localStorage.sim_library,app._knob.at,[...app._knob.tried],
      s.current,s.current.link,s.canUndo,location.href]);
  });

  await side(1).locator('[data-pick=setting]').click();
  await field('find').fill('Servers');
  await field('choices').locator('button').first().click();
  await page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  await page.click('[data-dia=keep]');
  await page.waitForFunction(() => {
    const k = app._knob;
    return k.range.every(v => k.lines.has(v)) && app._mixed().every(x => {
      const m = k.meters.get(app._knobRef(x));
      return m && m.now.size === m.points.length && m.was.size === m.points.length;
    });
  });
  const before = await snapshot();
  await field('pause-input').click();
  await settled();
  await pause('join').click();
  await settled();
  await turn(field('retune'),'ArrowRight');
  await turn(pause('duration'),'ArrowRight');
  await cursor(0).press('ArrowRight');
  await cursor(1).press('End');
  const pins = async () => Promise.all([cursor(0),cursor(1),field('slide',0),slide,field('retune'),
    pause('duration')].map(el => el.inputValue()));
  const initial = await pins();
  assert.deepEqual(initial,['41','72','40','40','2','1']);
  const pool = await field('delivery',0).innerText();
  const full = async (total,changes) => {
    assert.equal(await field('delivery-marks').getAttribute('data-changed'),String(changes));
    const text = (await field('delivery').innerText()).replace(/\s/g,'');
    assert.ok(text.includes('Totalsince' + await slide.inputValue() + ':' + total + '→42'),text);
  };
  await full(42,20);
  await page.evaluate(() => {
    const s = app._comparisonView.session, sample = s.nearbyPauses, run = traceRun;
    const counts = window.nearCounts = { scans:0, runs:0, pool:0 };
    traceRun = (...args) => {
      counts.runs++;
      if (args[0].nodes.some(n => n.type === 'pool')) counts.pool++;
      return run(...args);
    };
    s.nearbyPauses = async (...args) => {
      counts.scans++;
      const result = await sample.apply(s,args);
      if (window.holdNear) {
        window.holdNear = false;
        await new Promise(done => window.releaseNear = () => { done(); return args[5](); });
      }
      return result;
    };
    window.stopNear = () => { traceRun = run; delete s.nearbyPauses; };
  });
  const counts = () => page.evaluate(() => window.nearCounts);
  await open.click();
  await sampled();
  const measured = await counts();
  assert.equal(measured.scans,1);
  assert.ok(measured.runs > 0 && measured.runs <= 10); // One Tried, at most nine interruptions.
  assert.equal(measured.pool,0);

  // Find a quiet neighbor of two equally active but differently timed rows.
  const grid = () => panel.locator('button[data-origin][data-offset]:visible').evaluateAll(buttons => {
    const rows = new Map();
    for (const { dataset:{origin,offset,kind} } of buttons) {
      if (!rows.has(+origin)) rows.set(+origin,[]);
      rows.get(+origin)[offset-1] = kind;
    }
    return [...rows].sort(([a],[b]) => a-b);
  });
  const rows = await grid();
  assert.deepEqual(rows.map(([o]) => o),[36,37,38,39,40,41,42,43,44]);
  const shape = values => values.map(k => ({less:'-',more:'+',same:'.'})[k] || '?').join('');
  const changes = values => values.filter(k => k !== 'same').length;
  const candidates = rows.slice(0,-2).filter(([,a],i) => {
    const b = rows[i+1][1], c = rows[i+2][1];
    return !changes(c) && changes(a) === changes(b) && shape(a) !== shape(b);
  });
  const center = Number(initial[3]);
  const [[origin,a]] = candidates.sort(([x],[y]) => Math.abs(x+1-center)-Math.abs(y+1-center));
  const b = rows.find(([o]) => o === origin+1)[1];
  const offset = a.findIndex((kind,i) => kind !== b[i]) + 1;
  assert.deepEqual([origin,offset],[39,4]);
  assert.deepEqual(rows.map(([,values]) => shape(values)),
    Array(3).fill(['..-.+-.+','..-+.-+.','........']).flat());
  const detail = async (step,tried,paused) => {
    const text = await near('detail').innerText();
    assert.ok(text.includes('+' + offset) && text.includes(String(step)),text);
    assert.match(text,new RegExp('\\b' + tried + '\\D+' + paused + '\\b'));
  };
  const first = cell(origin,offset), second = cell(origin+1,offset);
  await second.hover();
  await detail(origin+1+offset,0,2);
  await first.click();
  await detail(origin+offset,2,2);
  await first.press('ArrowDown');
  assert.ok(await second.evaluate(el => el === document.activeElement));
  await detail(origin+1+offset,0,2);
  await second.press('ArrowUp');
  assert.deepEqual(await pins(),initial);
  assert.deepEqual(await counts(),measured);

  await near('try').click();
  await settled();
  assert.equal(await slide.inputValue(),String(origin));
  await cursor(1).press('End');
  await full(44,21);
  const tried = await counts();
  await field('delivery-jump').click();
  assert.equal(await cursor(1).inputValue(),String(origin+3));
  assert.match(await field('delivery').innerText(),/2\s*→\s*0/);
  await cursor(0).press('End');
  assert.deepEqual(await counts(),tried);
  await near('back').click();
  await settled();
  await sampled();
  assert.deepEqual(await grid(),rows);
  assert.deepEqual(await pins(),initial);
  assert.deepEqual(await counts(),tried); // Back restores cached readings, not another replay.
  await near('close').click();
  await panel.waitFor({state:'hidden'});
  await full(42,20);
  assert.equal(await field('delivery',0).innerText(),pool);
  assert.equal(await snapshot(),before);

  // Delay a completed sample past Escape and a new, clipped request.
  await turn(slide,'Home');
  await page.evaluate(() => window.holdNear = true);
  await open.click();
  await page.waitForFunction(() => !!window.releaseNear);
  assert.equal(await panel.getAttribute('aria-busy'),'true');
  assert.deepEqual(await grid(),[]);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  assert.ok(await slide.isVisible());
  await turn(slide,'End');
  await open.click();
  await sampled();
  const tail = await grid();
  assert.deepEqual(tail.map(([o,k]) => [o,k.filter(x => x === 'end').length]),
    [[67,3],[68,4],[69,5],[70,6],[71,7]]);
  assert.equal(await page.evaluate(() => window.releaseNear()),false);
  assert.deepEqual(await grid(),tail);
  await near('close').click();
  // A change on either side retires old rows even after a successful Try.
  await open.click();
  await sampled();
  await cell(69,1).click();
  await near('try').click();
  await settled();
  assert.equal(await slide.inputValue(),'69');
  assert.ok(await near('back').isVisible());
  await turn(field('slide',0),'ArrowRight');
  assert.ok(await near('back').isHidden());
  assert.equal(await slide.inputValue(),'69');
  await page.evaluate(() => window.stopNear());

  // Exercise the opposite side, zero duration, invalid input and cancellation.
  assert.deepEqual(await page.evaluate(async () => {
    const s = app._comparisonView.session, pair = s.current, input = s.pauseInputs(0)[0].id;
    const output = (await s.previewPause(0,input,0)).outputs[0].id;
    const run = (d,o,live,id=output) => s.nearbyPauses(0,input,id,d,o,live);
    const flat = await run(0,0), last = await run(9,63);
    const invalid = [];
    for (const args of [[1,-1],[0,72],[1,1.5],[9,64],[1,0,undefined,'unknown']]) {
      try { await run(...args); invalid.push(false); } catch { invalid.push(true); }
    }
    return [flat.map(r => r.origin),flat.every(r => r.cells.length === 8 &&
      r.cells.every((c,i) => c.kind === 'same' && c.step === r.origin+i+1 && c.tried === c.paused)),
      last.map(r => r.origin),invalid,await run(1,0,()=>false),s.current === pair];
  }),[[0,1,2,3,4],true,[59,60,61,62,63],[true,true,true,true,true],null,true]);
  await pause('exit').click();
  await page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  assert.equal(await snapshot(),before);
  assert.equal(await page.locator('[data-pair]').count(),1);
  await page.click('[data-dia=close]');
};
