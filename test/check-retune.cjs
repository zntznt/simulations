'use strict';

const { setup } = require('./check-deliveries.cjs');

module.exports = async function checkRetune(page, assert) {
  await setup(page);
  const side = i => page.locator('.dia-side').nth(i);
  const field = (i,k) => side(i).locator('[data-dia="' + k + '"]');
  const pause = k => page.locator('[data-dia="pause-' + k + '"]:visible');
  const ready = () => page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  const settled = () => page.waitForSelector('[data-dia=pause-panel][aria-busy=false]');
  const step = i => field(i,'delivery-step'), setting = i => field(i,'retune');
  const jump = field(1,'delivery-jump');
  const reading = i => field(i,'delivery').innerText();
  const turn = async (control,key) => { await control.press(key); await settled(); };
  const restore = async i => { await field(i,'retune-reset').click(); await settled(); };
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
  const before = await snapshot();
  await field(0,'pause-input').click();
  await settled();
  await pause('join').click();
  await settled();
  assert.equal(await pause('duration').inputValue(),'0');
  await turn(pause('duration'),'ArrowRight');
  await turn(pause('duration'),'ArrowRight');
  assert.ok(await page.locator('[data-dia=keep]').isHidden());
  assert.ok(await setting(1).isVisible());

  // Discover the first difference from the origin, not by dialing in its step.
  assert.equal(await step(1).inputValue(),'40');
  await jump.click();
  assert.equal(await step(1).inputValue(),'44');
  const original = await reading(1);
  assert.match(original,/1\s*→\s*0[\s\S]*Total since 40:\s*4\s*→\s*3/);
  await step(0).press('End');
  const pool = await reading(0);
  assert.match(pool,/Total since 40:\s*32\s*→\s*32/);
  const pinned = async (servers,at) => {
    assert.equal(await pause('join').getAttribute('aria-pressed'),'true');
    assert.equal(await pause('duration').inputValue(),'2');
    assert.equal(await setting(1).inputValue(),String(servers));
    assert.equal(await setting(0).isDisabled(),servers !== 1);
    assert.equal(await step(1).inputValue(),String(at));
    assert.equal(await step(0).inputValue(),'72');
    assert.equal(await reading(0),pool);
  };
  await pinned(1,44);
  await turn(setting(1),'ArrowRight');
  await pinned(2,44);
  const changed = await reading(1);
  assert.match(changed,/0\s*→\s*0[\s\S]*Total since 40:\s*4\s*→\s*2/);
  assert.equal(await snapshot(),before);

  // Wait for unrelated Mixer sampling to finish before counting replays.
  await page.waitForFunction(() => {
    const k = app._knob;
    return k.range.every(v => k.lines.has(v)) && app._mixed().every(x => {
      const m = k.meters.get(app._knobRef(x));
      return m && m.now.size === m.points.length && m.was.size === m.points.length;
    });
  });
  // Jump and return must inspect the new evidence, not replay or go back to 40.
  await page.evaluate(() => {
    const run = traceRun;
    let count = 0;
    traceRun = (...args) => { count++; return run(...args); };
    window.endCount = () => { traceRun = run; return count; };
  });
  await jump.click();
  await pinned(2,43);
  await jump.press('Enter');
  await pinned(2,44);
  assert.equal(await reading(1),changed);
  await restore(1);
  assert.equal(await page.evaluate(() => window.endCount()),0);
  await pinned(1,44);
  assert.equal(await reading(1),original);

  await step(1).press('End');
  const end = await reading(1);
  assert.match(end,/Total since 40:\s*32\s*→\s*31/);
  await turn(setting(1),'ArrowRight');
  await pinned(2,72);
  assert.match(await reading(1),/Total since 40:\s*42\s*→\s*40/);
  await restore(1);
  await pinned(1,72);
  assert.equal(await reading(1),end);

  await setting(1).press('ArrowRight');
  await turn(setting(1),'ArrowLeft');
  await pinned(1,72);
  assert.equal(await reading(1),end);

  // Zero would remove the very input being interrupted. Do not silently
  // substitute the model rate or report an unchanged delivery.
  await turn(setting(0),'Home');
  assert.equal(await setting(0).inputValue(),'0');
  assert.match(await page.locator('#diagrams').innerText(),/cannot|unavailable|positive|above zero|greater than 0|not measured/i);
  await restore(0);
  await pinned(1,72);
  assert.equal(await reading(1),end);

  // Leaving mid-turn must not bring the override back on rejoining.
  await setting(1).press('ArrowRight');
  await pause('join').click();
  await settled();
  assert.ok(await setting(1).isHidden());
  await pause('join').click();
  await settled();
  await pinned(1,72);
  assert.equal(await reading(1),end);

  // Exit with a temporary trial still showing, then recall the entry stop.
  await turn(setting(1),'ArrowRight');
  await pinned(2,72);
  await pause('exit').click();
  await ready();
  assert.equal(await field(1,'value').inputValue(),'1');
  assert.equal(await snapshot(),before);
  assert.equal(await page.locator('[data-pair]').count(),1);
  await page.locator('[data-pair]').click();
  await ready();
  assert.equal(await snapshot(),before);
  await page.click('[data-dia=close]');

  // Identical route labels, unequal horizons, and a Tried value distinct
  // from both the authored rate and the temporary rate. Only wire two stops.
  assert.deepEqual(await page.evaluate(async () => {
    const base = dslParse('economy v1\nsource A\npool Bin\nA -> Bin : 1\nA -> Bin : 2');
    const s = new ComparisonSession({name:'A',base},{name:'A',base});
    const pair = await s.preview(...[0,1].map(i => {
      const { controls, listeners } = s.source(i);
      return {control:controls.find(c => c.key === 'rate'),listener:listeners[0],value:3,steps:4+i,at:1+i};
    }));
    const wire = s.pauseInputs(0)[1].id;
    const result = await s.previewPause(0,wire,2,()=>true,4);
    return [pair[0].trial,result.triedTrial,result.trial,pair === s.current,
      await s.previewPause(0,wire,2,()=>false,4)];
  }), [[0,5,10,15,20],[0,6,12,18,24],[0,6,10,14,20],true,null]);
};
