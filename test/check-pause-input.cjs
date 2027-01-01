'use strict';

async function setup(page) {
  await page.evaluate(() => {
    app._dismissWelcome();
    const queue = label => {
      const d = app.diagram;
      d.seed = 'clear-1';
      const q = [...d.nodes.values()].find(n => n.label === label);
      Object.assign(q, { capacity:4, processTime:3 });
      return [q, [...d.connections.values()].find(c => c.targetId === q.id)];
    };
    app._demoQueue();
    const [, arrivals] = queue('Service Desk');
    Object.assign(arrivals, { rateMode:RateMode.FIXED, rate:2, label:'' });
    localStorage.setItem('sim_library',JSON.stringify([{name:'Desk', data:app.diagram.toJSON()}]));
    app._clearAll();
    app._demoFactory();
    const [assembly, feed] = queue('Assembly Station');
    Object.assign(feed, { rateMode:RateMode.FORMULA, formula:'step > 40 and step <= 53 ? 0 : 2' });
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    document.getElementById('knob-steps').value = '80';
    app._knobWatch = assembly.id;
    app._openKnob(assembly.id,false,{key:'processTime',watch:assembly.id});
  });
  await page.waitForFunction(() => app._knob.steps === 80 && app._played());
  await page.evaluate(() => app._stayAt(40));
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(),
    app._undoStack, app._redoStack, localStorage.getItem('sim_library'), app._knob.at, [...app._knob.tried]]));
  const before = await live();
  const ready = () => page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  const side = page.locator('.dia-side').nth(1);
  const field = key => side.locator('[data-dia="'+key+'"]');
  const choose = async (kind, name) => {
    await side.locator('[data-pick="'+kind+'"]').click();
    await field('find').fill(name);
    await field('choices').locator('button').first().click();
    await ready();
  };
  await page.click('#dia-open');
  await page.locator('[data-entry]').first().click();
  await ready();
  await choose('setting','Process time');
  await choose('listener','In system');
  await field('value').fill('4');
  await field('value').press('Tab');
  await ready();
  const pause = k => page.locator('[data-dia="pause-'+k+'"]:visible');
  const settled = () => page.waitForSelector('[data-dia=pause-panel][aria-busy=false]');
  const open = async () => { await field('pause-input').click(); await settled(); };
  const set = async (key,...values) => {
    await pause(key).evaluate((el, values) => {
      for (const v of values) {
        el.value = v;
        el.dispatchEvent(new Event('input',{bubbles:true}));
      }
    }, values);
    await settled();
  };
  return { open, pause, set, settled, choose, field, live, before };
}

module.exports = async function checkPauseInput(page, assert) {
  // An independent pool: interrupt just one inflow, then resume its Tried
  // rate, not its authored rate. The other inflow continues throughout.
  assert.deepEqual(await page.evaluate(async () => {
    const base = dslParse('economy v1\nseed: pause\nsource A @ 100,100\nsource B @ 100,300\npool Bin @ 350,100 = 0 cap=50\nA -> Bin : 1\nB -> Bin : 2');
    const s = new ComparisonSession({name:'A', base}, {name:'B', base});
    const pick = i => {
      const { controls, listeners } = s.source(i);
      return { control:controls.find(c => c.key==='rate' && c.value===1),
        listener:listeners.find(l => l.label==='Bin'), value:3, steps:4, at:1 };
    };
    const pair = await s.preview(pick(0),pick(1));
    const wires = s.pauseInputs(0), out = [];
    for (const wire of wires) out.push((await s.previewPause(0,wire.id,2)).trial);
    return [pair[0].trial, ...out, pair===s.current];
  }), [[0,5,10,15,20],[0,5,7,9,14],[0,5,8,11,16],true]);
  const { open, pause, set, settled, choose, field, live, before } = await setup(page);
  const current = () => page.evaluate(() => app._comparisonView.session.current);
  const original = await current();
  assert.deepEqual(original.map(x => [x.at,x.steps,x.value,x.trial[x.at]]), [[40,80,3,4],[40,80,4,4]]);
  assert.equal(original[0].trial.indexOf(0,41),50);
  assert.ok(await page.evaluate(async () => {
    const s = app._comparisonView.session, inputs = s.pauseInputs(1);
    if (s.pauseInputs(0).length || inputs.length !== 1 || !inputs[0].name.includes('Arrivals')) return false;
    const {id} = inputs[0], trial = s.current[1].trial;
    const base = await s.previewPause(1,id,0);
    const end = await s.previewPause(1,id,40);
    return JSON.stringify(base.trial) === JSON.stringify(trial) &&
      end.zero === 54 && end.refill == null && await s.previewPause(1,id,12,()=>false) === null;
  }), 'fixed input only, identity, closed through last step, cancellation');
  await page.click('[data-dia=keep]');
  const restored = async () => {
    await pause('panel').waitFor({state:'hidden'});
    assert.deepEqual(await current(),original);
    assert.deepEqual(JSON.parse(await live()),JSON.parse(before));
    assert.equal(await page.locator('[data-pair]').count(),1);
    assert.equal(await field('step').inputValue(),'40');
    assert.equal(await field('value').inputValue(),'4');
  };
  const status = () => pause('status').innerText();
  await open();
  assert.deepEqual(await pause('duration').evaluate(e => [e.min,e.max,e.value]),['0','40','0']);
  await set('duration',12,14,13);
  await set('step',54);
  assert.equal(await pause('duration').inputValue(),'13');
  assert.match(await status(),/1\s*→\s*2/);
  assert.doesNotMatch(await status(),/\b55\b/);
  await pause('duration').press('ArrowRight');
  await settled();
  assert.equal(await pause('duration').inputValue(),'14');
  assert.ok(await pause('duration').evaluate(el => el === document.activeElement));
  // Fieldwork can still be populating the Factory mixer behind Compare.
  // Let those runs finish before counting calls from the reading cursor.
  await page.waitForFunction(() => {
    const k = app._knob;
    return k.range.every(v => k.lines.has(v)) && app._mixed().every(x => {
      const m = k.meters.get(app._knobRef(x));
      return m && m.now.size === m.points.length && m.was.size === m.points.length;
    });
  }, null, { timeout:30000 });
  await page.evaluate(() => {
    const s = app._comparisonView.session;
    const preview = s.previewPause, run = traceRun;
    window.reruns = 0;
    s.previewPause = function(...args) { window.reruns++; return preview.apply(this,args); };
    traceRun = (...args) => { window.reruns++; return run(...args); };
    window.restoreRuns = () => { delete s.previewPause; traceRun = run; return window.reruns; };
  });
  await set('step',55);
  assert.match(await status(),/0\s*→\s*2/);
  await pause('step').press('ArrowLeft');
  assert.match(await status(),/1\s*→\s*0/);
  assert.match(await status(),/\b54\b/);
  assert.match(await status(),/\b55\b/);
  assert.equal(await page.evaluate(() => window.restoreRuns()),0);
  assert.deepEqual(await current(),original);
  assert.deepEqual(JSON.parse(await live()),JSON.parse(before));
  await pause('exit').click();
  await restored();
  await open();
  assert.equal(await pause('duration').inputValue(),'0');
  // Leave before the pending duration can publish its result.
  await pause('duration').evaluate(el => {
    el.value = '14';
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await pause('duration').press('Escape');
  assert.ok(await field('pause-input').evaluate(el => el === document.activeElement));
  await restored();
  await choose('listener','Turned away');
  assert.ok(await field('pause-input').isHidden());
  assert.deepEqual(await page.evaluate(() => app._comparisonView.session.pauseInputs(1)),[]);
  await page.locator('[data-pair]').first().click();
  await restored();
  await page.click('[data-dia=close]');
  assert.deepEqual(JSON.parse(await live()),JSON.parse(before));
};

module.exports.setup = setup;
