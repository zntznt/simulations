'use strict';

const { setup } = require('./check-deliveries.cjs');

module.exports = async function checkSlidePause(page, assert) {
  await setup(page);
  const side = i => page.locator('.dia-side').nth(i);
  const field = (i,k) => side(i).locator('[data-dia="' + k + '"]');
  const pause = k => page.locator('[data-dia="pause-' + k + '"]:visible');
  const ready = () => page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  const settled = () => page.waitForSelector('[data-dia=pause-panel][aria-busy=false]');
  const click = async el => { await el.click(); await settled(); };
  const turn = async (el,key) => { await el.press(key); await settled(); };
  const slide = i => field(i,'slide'), step = i => field(i,'delivery-step');
  const read = i => field(i,'delivery').innerText();
  const servers = field(1,'retune'), duration = pause('duration');
  const marks = field(1,'delivery-marks'), jump = field(1,'delivery-jump');
  const snapshot = () => page.evaluate(() => {
    const s = app._comparisonView.session;
    return JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),SimRandom.getState(),
      app._undoStack,app._redoStack,localStorage.sim_library,app._knob.at,[...app._knob.tried],
      s.current,s.current.link,s.canUndo,location.href]);
  });

  await side(1).locator('[data-pick=setting]').click();
  await field(1,'find').fill('Servers');
  await field(1,'choices').locator('button').first().click();
  await ready();
  await page.click('[data-dia=keep]');
  // Finish unrelated Mixer sampling before counting trace runs.
  await page.waitForFunction(() => {
    const k = app._knob;
    return k.range.every(v => k.lines.has(v)) && app._mixed().every(x => {
      const m = k.meters.get(app._knobRef(x));
      return m && m.now.size === m.points.length && m.was.size === m.points.length;
    });
  });
  const before = await snapshot();
  await click(field(1,'pause-input'));
  await click(pause('join'));
  await turn(servers,'ArrowRight');
  await turn(duration,'ArrowRight');
  assert.equal(await step(1).inputValue(),'40');
  await turn(slide(1),'ArrowRight'); // The cursor starts on top of the origin.
  assert.equal(await step(1).inputValue(),'40');
  assert.match(await read(1),/not started/i);
  await turn(slide(1),'ArrowLeft');
  for (const i of [0,1]) await step(i).press('End');
  const pool = await read(0);
  const row = async (origin,total,changes) => {
    assert.equal(await slide(1).inputValue(),String(origin));
    assert.equal(await slide(0).inputValue(),'40');
    assert.equal(await servers.inputValue(),'2');
    assert.equal(await duration.inputValue(),'1');
    for (const i of [0,1]) assert.equal(await step(i).inputValue(),'72');
    assert.equal(await read(0),pool);
    assert.match(await read(1),/Done/);
    assert.ok((await read(1)).replace(/\s/g,'').includes('Totalsince' + origin + ':' + total + '→42'));
    assert.equal(await marks.getAttribute('data-changed'),String(changes));
    assert.equal(await marks.getAttribute('data-missing'),'0');
  };
  await row(40,42,20);
  const initial = await read(1);
  await page.evaluate(() => {
    const s = app._comparisonView.session, preview = s.previewPause, run = traceRun;
    let runs = 0; window.poolRuns = 0;
    window.slideSides = [];
    traceRun = (...args) => { runs++; if (args[0].nodes.some(n => n.type === 'pool')) window.poolRuns++; return run(...args); };
    window.slideRuns = () => runs;
    window.stopSlideCounts = () => { traceRun = run; delete s.previewPause; };
    s.previewPause = async (...args) => {
      window.slideSides.push(args[0]);
      const result = await preview.apply(s,args);
      if (args[5] === 38) await new Promise(done => window.releaseSlide = done);
      return result;
    };
  });
  const inspect = async first => {
    const runs = await page.evaluate(() => window.slideRuns());
    await jump.click();
    assert.equal(await step(1).inputValue(),String(first));
    assert.match(await read(1),/2\s*→\s*0/);
    await jump.press('Enter');
    assert.equal(await step(1).inputValue(),'72');
    assert.equal(await page.evaluate(() => window.slideRuns()),runs);
  };
  await inspect(43);
  await turn(slide(1),'ArrowRight');
  await row(41,42,0);
  assert.equal(await jump.getAttribute('aria-disabled'),'true');
  await slide(1).press('ArrowLeft');
  await turn(slide(1),'ArrowLeft');
  await row(39,44,21);
  await inspect(42);

  // A late response must not replace the restored timing.
  await slide(1).press('ArrowLeft');
  await page.waitForFunction(() => !!window.releaseSlide);
  assert.equal(await pause('panel').getAttribute('aria-busy'),'true');
  await click(field(1,'slide-reset'));
  await page.evaluate(() => window.releaseSlide());
  await row(40,42,20);
  assert.equal(await read(1),initial);
  assert.ok(await page.evaluate(() => window.poolRuns === 0 && window.slideSides.length > 0 && window.slideSides.every(i => i === 1)));
  await inspect(43);
  await jump.click();
  await step(1).press('ArrowRight');
  assert.match(await read(1),/at 44:\s*0\s*→\s*2/);
  await step(1).press('End');
  await page.evaluate(() => window.stopSlideCounts());
  assert.equal(await snapshot(),before);

  // Both origins constrain duration, even on the side without a temporary setting.
  await turn(duration,'ArrowRight');
  await turn(slide(0),'End');
  assert.equal(await slide(0).inputValue(),'70');
  assert.equal(await duration.getAttribute('max'),'2');
  assert.equal(await servers.inputValue(),'2');
  await turn(slide(1),'Home');
  assert.equal(await slide(1).inputValue(),'0');
  assert.equal(await duration.getAttribute('max'),'2');
  await click(pause('join'));
  assert.equal(await duration.getAttribute('max'),'32');
  assert.match(await pause('from').innerText(),/step 40/);
  await click(pause('join'));
  for (const i of [0,1]) assert.equal(await slide(i).inputValue(),'40');
  assert.equal(await servers.inputValue(),'1');

  // A longer pause can fit the shifted starts but not the original pair.
  for (const i of [0,1]) await turn(slide(i),'Home');
  await turn(duration,'End');
  assert.equal(await duration.inputValue(),'72');
  assert.equal(await pause('join').getAttribute('aria-disabled'),'true');
  assert.equal(await field(1,'slide-reset').getAttribute('aria-disabled'),'true');
  assert.match(await pause('leave-note').innerText(),/32/);
  await turn(duration,'Home');
  assert.equal(await marks.getAttribute('data-changed'),'0');
  for (const i of [0,1]) await click(field(i,'slide-reset'));
  for (let n = 0; n < 2; n++) await turn(duration,'ArrowRight');

  // Simulate an incomplete second output. Switching outputs must read the
  // selected samples, not reuse the marks or replay the current selection.
  await page.evaluate(() => {
    const s = app._comparisonView.session, preview = s.previewPause;
    s.previewPause = async (...args) => {
      const r = await preview.apply(s,args);
      if (!r || args[0] !== 1) return r;
      const tried = r.outputs[0].tried, paused = tried.slice();
      paused[50] = null;
      return {...r,outputs:[...r.outputs,{name:'Other',id:'other',tried,paused}]};
    };
  });
  await turn(servers,'ArrowRight');
  await turn(slide(1),'ArrowLeft');
  const changed = await marks.getAttribute('data-changed');
  assert.ok(Number(changed) > 0);
  await field(1,'delivery-wire').click();
  assert.match(await read(1),/Other/);
  assert.equal(await marks.getAttribute('data-changed'),'0');
  assert.equal(await marks.getAttribute('data-missing'),'1');
  await field(1,'delivery-wire').click();
  assert.equal(await marks.getAttribute('data-changed'),changed);
  await page.evaluate(() => { delete app._comparisonView.session.previewPause; });
  await pause('exit').click();
  await ready();
  assert.equal(await snapshot(),before);
  assert.equal(await page.locator('[data-pair]').count(),1);
  await page.locator('[data-pair]').click();
  await ready();
  assert.equal(await snapshot(),before);
  await page.click('[data-dia=close]');

  // Absolute step indices, excluding the prefix and anything beyond the horizon.
  assert.deepEqual(await page.evaluate(() => pauseDeliveryMarks({
    tried:[null,0,1,2,null,1,0],paused:[null,1,1,0,0,null,1]
  },1,5)),{changed:[3],missing:[4,5]});
  assert.deepEqual(await page.evaluate(async () => {
    const base = dslParse('economy v1\nsource A\npool Bin\nA -> Bin : 1\nA -> Bin : 2');
    const s = new ComparisonSession({name:'A',base},{name:'B',base});
    const pair = await s.preview(...[0,1].map(i => {
      const {controls,listeners} = s.source(i);
      return {control:controls.find(c => c.key === 'rate'),listener:listeners[0],value:3,steps:4+i,at:1+i};
    }));
    const run = (i,d,origin,live) => s.previewPause(i,s.pauseInputs(i)[1].id,d,live,4,origin);
    const rejected = [];
    for (const [d,o] of [[1,-1],[1,1.5],[2,3],[0,4]]) {
      try { await run(0,d,o); rejected.push(false); } catch (e) { rejected.push(e instanceof RangeError); }
    }
    return [rejected,(await run(0,1,3)).trial,(await run(1,2,3)).trial,
      (await run(0,0,3)).trial,await run(0,1,3,()=>false),s.current === pair];
  }),[[true,true,true,true],[0,6,12,18,22],[0,6,12,18,22,26],[0,6,12,18,24],null,true]);
};
