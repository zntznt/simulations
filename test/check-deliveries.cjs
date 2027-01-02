'use strict';

async function setup(page) {
  await page.evaluate(() => {
    app._dismissWelcome();
    const model = kind => dslParse('economy v1\nseed: phase-1\nsource Feed @ 100,100\n' +
      kind + '\ndrain Done @ 540,100\nFeed -> Work : 2\nWork -> Done : 1');
    localStorage.setItem('sim_library', JSON.stringify([
      { name:'Queue', data:model('queue Work @ 320,100 cap=4 time=1') }
    ]));
    app._clearAll();
    app.diagram.loadJSON(model('pool Work @ 320,100 = 0 cap=4'));
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    document.getElementById('knob-steps').value = '72';
    app._knobWatch = [...app.diagram.nodes.values()].find(n => n.label === 'Work').id;
    app._openKnob([...app.diagram.connections.keys()][0]);
  });
  await page.waitForFunction(() => app._knob.steps === 72 && app._played());
  await page.evaluate(() => app._stayAt(40));
  const ready = () => page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  await page.click('#dia-open');
  await page.locator('[data-entry]').first().click();
  await ready();
  const side = page.locator('.dia-side').nth(1);
  for (const [kind, term] of [['setting','Rate'], ['listener','In system']]) {
    await side.locator('[data-pick="' + kind + '"]').click();
    await side.locator('[data-dia=find]').fill(term);
    await side.locator('[data-dia=choices] button').first().click();
    await ready();
  }
}

module.exports = async function checkDeliveries(page, assert) {
  await setup(page);
  assert.deepEqual(await page.evaluate(() => app._comparisonView.session.current.map(x =>
    [x.at,x.steps,x.value,x.trial[x.at]])), [[40,72,2,3],[40,72,2,3]]);

  // Reverse the models and offset their clocks. Each total starts after its own origin.
  assert.deepEqual(await page.evaluate(async () => {
    const s = new ComparisonSession({name:'Queue',base:JSON.parse(localStorage.sim_library)[0].data},
      {name:'Pool',base:app.diagram.toJSON()});
    const pair = await s.preview(...[0,1].map(i => {
      const {controls,listeners} = s.source(i);
      return {control:controls.find(c => c.key === 'rate'), listener:listeners[0], value:2, at:40+i, steps:72};
    }));
    const results = [];
    for (const d of [0,1,2,3]) for (const [i,x] of pair.entries()) {
      const {outputs,zero,refill} = await s.previewPause(i,s.pauseInputs(i)[0].id,d);
      const r = pauseDelivery(outputs[0],x.at,x.steps,x.steps);
      results.push([zero ?? null, refill ?? null, r.first ?? null, r.triedTotal,r.pausedTotal]);
    }
    return results;
  }), [
    [null,null,null,32,32], [null,null,null,31,31],
    [null,null,null,32,32], [null,null,null,31,31],
    [null,null,44,32,31], [null,null,null,31,31],
    [43,44,44,32,30], [44,45,45,31,30]
  ]);
  assert.deepEqual(await page.evaluate(() => {
    const wire = {tried:[null,0,1,1], paused:[null,0,null,1]};
    const idle = pauseDelivery(wire,0,1,3), gap = pauseDelivery(wire,0,3,3);
    return [idle.paused,idle.pausedTotal,gap.paused,gap.pausedTotal == null,gap.incomplete];
  }), [0,0,1,true,true]);
  assert.deepEqual(await page.evaluate(async () => {
    const model = extra => dslParse('economy v1\nsource A\npool Bin\nA -> Bin : 2' + extra);
    const s = new ComparisonSession({name:'Store',base:model('')},
      {name:'Ship',base:model('\ndrain B\nBin -> B : 1\nBin -> B : 0')});
    await s.preview(...[0,1].map(i => {
      const {controls,listeners} = s.source(i);
      return {control:controls.find(c => c.key === 'rate'),listener:listeners[0],value:2,steps:6,at:2};
    }));
    const run = (i,live) => s.previewPause(i,s.pauseInputs(i)[0].id,1,live);
    const [a,b] = (await run(1)).outputs;
    return [(await run(0)).outputs.length,a.id !== b.id,a.name !== b.name,
      a.tried[4],b.tried[4],await run(1,()=>false)];
  }), [0,true,true,1,0,null]);

  const field = (i,k) => page.locator('.dia-side').nth(i).locator('[data-dia="' + k + '"]');
  const pause = k => page.locator('[data-dia="pause-' + k + '"]:visible');
  const settled = () => page.waitForSelector('[data-dia=pause-panel][aria-busy=false]');
  const join = async i => {
    await field(i,'pause-input').click();
    await settled();
    await pause('join').click();
    await settled();
    assert.equal(await pause('join').getAttribute('aria-pressed'),'true');
  };
  const set = (el,...values) => el.evaluate((el,vs) => {
    for (const value of vs) {
      el.value = value;
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }
  },values);
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),
    SimRandom.getState(),app._undoStack,app._redoStack,localStorage.sim_library,app._knob.at,
    [...app._knob.tried],app._comparisonView.session.current,location.href]));
  await page.click('[data-dia=keep]');
  const before = await live();
  const slider = pause('duration'), step = i => field(i,'delivery-step');
  const reading = i => field(i,'delivery').innerText();
  const turn = async key => { await slider.press(key); await settled(); };
  await join(0);
  await turn('ArrowRight');
  for (const i of [0,1]) {
    await step(i).press('End');
    assert.match(await reading(i),/Done[\s\S]*1\s*→\s*1[\s\S]*32\s*→\s*32/);
    await set(step(i),40);
  }
  await turn('ArrowRight');
  // The background mixer also uses traceRun. Let its sampling finish.
  await page.waitForFunction(() => {
    const k = app._knob;
    return k.range.every(v => k.lines.has(v)) && app._mixed().every(x => {
      const m = k.meters.get(app._knobRef(x));
      return m && m.now.size === m.points.length && m.was.size === m.points.length;
    });
  });
  await page.evaluate(() => {
    const run = traceRun;
    let runs = 0;
    traceRun = (...args) => { runs++; return run(...args); };
    window.restoreRuns = () => { traceRun = run; return runs; };
  });
  const jump = field(1,'delivery-jump');
  await jump.click();
  assert.equal(await step(1).inputValue(),'44');
  assert.equal(await step(0).inputValue(),'40');
  assert.match(await reading(1),/1\s*→\s*0[\s\S]*4\s*→\s*3/);
  await jump.press('Enter');
  assert.equal(await step(1).inputValue(),'40');
  await jump.click();
  await step(1).press('ArrowRight');
  assert.match(await reading(1),/1\s*→\s*1[\s\S]*5\s*→\s*4/);
  await step(1).press('End');
  assert.match(await reading(1),/32\s*→\s*31/);
  assert.equal(await page.evaluate(() => window.restoreRuns()),0);
  await turn('ArrowRight');
  for (const i of [0,1]) {
    await set(step(i),45);
    assert.match(await reading(i),i ? /1\s*→\s*0[\s\S]*5\s*→\s*3/ : /1\s*→\s*1[\s\S]*5\s*→\s*4/);
  }
  // Hold one old response until a newer pair is already on screen.
  await page.evaluate(() => {
    const s = app._comparisonView.session, preview = s.previewPause;
    s.previewPause = async (...args) => {
      const result = await preview.apply(s,args);
      if (args[0] === 1 && args[2] === 4) await new Promise(done => window.releaseOld = done);
      return result;
    };
  });
  await set(slider,4);
  await page.waitForFunction(() => !!window.releaseOld);
  assert.equal(await pause('panel').getAttribute('aria-busy'),'true');
  await set(slider,1,3,2);
  await settled();
  await page.evaluate(() => { delete app._comparisonView.session.previewPause; window.releaseOld(); });
  await step(1).press('End');
  assert.equal(await slider.inputValue(),'2');
  assert.match(await reading(1),/32\s*→\s*31/);
  assert.equal(await live(),before);
  await pause('exit').click();
  assert.equal(await live(),before);
  assert.equal(await page.locator('[data-pair]').count(),1);

  await set(field(1,'step'),70);
  const offset = await live();
  // A shorter horizon may prevent joining; never shorten a chosen pause.
  await field(0,'pause-input').click();
  await settled();
  await set(slider,3);
  await settled();
  assert.ok(await pause('join').evaluate(el => el.disabled || el.getAttribute('aria-disabled') === 'true'));
  assert.equal(await slider.inputValue(),'3');
  await pause('exit').click();
  await join(1);
  assert.equal(await slider.getAttribute('max'),'2');
  await set(slider,2);
  await slider.press('Escape');
  await pause('panel').waitFor({state:'hidden'});
  assert.ok(await field(1,'pause-input').evaluate(el => document.activeElement === el));
  assert.equal(await live(),offset);
  await page.click('[data-dia=close]');
};

module.exports.setup = setup;
