'use strict';

module.exports = async function checkMoments(page, assert) {
  const $ = id => page.locator('#'+id);
  const ready = () => page.waitForFunction(() => {
    const m = app._knob.map;
    return app._played() && m && m.runs.size === 25 && document.querySelector('#knob-grid').getAttribute('aria-busy') === 'false';
  });
  await page.evaluate(() => {
    app._demoFactory();
    app.diagram.seed = 'perf';
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    const id = name => [...app.diagram.nodes.values()].find(n=>n.label===name).id;
    document.getElementById('knob-steps').value = '80';
    app._knobWatch = id('Shipping');
    app._openKnob(id('Circuit Lab'));
    app._knob.key = 'inputAmount';
    app._turnTo(app._knob,1);
    app._refreshKnob();
  });
  await page.waitForFunction(()=>app._played() && app._knob.after.last===80);
  await page.evaluate(()=>app._stayAt(17));
  await $('lens-keep').click();
  await $('knob-two').selectOption({label:'Assembly Station, Process time'});
  await ready();
  const rows = async expected => {
    const hits = await page.evaluate(()=>app._knob.matches);
    assert.deepEqual(hits,expected.flatMap(y=>[1,2,3,4,5].map(x=>[x,y])));
    assert.equal(await page.locator('#knob-grid td.lens-hit').count(),hits.length);
  };
  const state = () => page.evaluate(()=>{
    const k=app._knob;
    return JSON.stringify([app.diagram.toJSON(),app.engine.step,k.steps,k.at,k.watch,[...k.tried]]);
  });
  const before = await state();
  await rows([3,4,5]);
  await $('lens-two').click();
  const mark = $('lens-mark');
  assert.equal(await mark.inputValue(),'17');
  await rows([3,4,5]);
  await mark.press('ArrowLeft');
  assert.equal(await mark.inputValue(),'16');
  await mark.press('Home');
  assert.equal(await mark.inputValue(),'0');
  await rows([3,4,5]);
  await mark.press('End');
  assert.equal(await mark.inputValue(),'80');
  const set = t => mark.evaluate((el,t)=>{ el.value=t; el.dispatchEvent(new Event('input',{bubbles:true})); },t);
  const measured=await page.evaluateHandle(()=>[...app._knob.map.runs.values()]);
  await set(19);
  assert(await measured.evaluate(runs=>[...app._knob.map.runs.values()].every((run,i)=>run===runs[i])));
  await rows([3,4]);
  assert.match(await $('lens-b').textContent(),/19 → 5 · 15/);
  assert.match(await $('knob-cell-1-5').getAttribute('aria-label'),/A only/);
  assert.match(await $('knob-cell-1-2').getAttribute('aria-label'),/B only/);
  const box=await mark.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  assert.notEqual(await mark.inputValue(),'19');
  await page.keyboard.press('Escape');
  await page.mouse.move(box.x+box.width*0.8,box.y+box.height/2);
  await page.mouse.up();
  assert.equal(await mark.inputValue(),'19');
  await rows([3,4]);
  assert.equal(await state(),before);
  // The marks can each have matches without a single joint match. A truncated
  // candidate is unmeasured, not another failure and not a zero reading.
  const gap = await page.evaluate(()=>{
    const k=app._knob, runs=app._cellRuns();
    const originals=runs.map(r=>r.values.get(k.watch)), kept=k.lens.trial;
    const samples=(a,b)=>{ const v=kept.slice();v[17]=a;v[19]=b;return v; };
    try {
      k.lens.trial=samples(0,0);
      runs.forEach((r,i)=>r.values.set(k.watch,i===0?samples(0,0).slice(0,18):i%2?samples(1,0):samples(0,1)));
      app._drawMap();
      return [k.ties,k.tiesB,k.matches.length,document.getElementById('lens-count').textContent,
        document.querySelectorAll('#knob-grid td.lens-hit').length,document.getElementById('lens-next').disabled];
    } finally {
      k.lens.trial=kept;
      runs.forEach((r,i)=>r.values.set(k.watch,originals[i]));
      app._drawMap();
    }
  });
  assert.deepEqual(gap,[13,12,0,'No match in 24',0,true]);
  await $('lens-path').click();
  await rows([3]);
  await $('lens-step').click();
  await rows([3,4,5]);
  await $('lens-two').click(); await set(19);
  await $('knob-cell-1-2').click();
  assert(await $('lens-try').isDisabled());
  await $('lens-next').click();
  assert.deepEqual(await page.evaluate(()=>app._knob.inspect),[1,3]);
  await page.locator('#lens-shift [data-move=down]').click();
  assert.equal(await page.locator('#knob-grid td[data-response]').count(),10);
  assert.equal(await page.locator('#knob-grid td[data-response=same]').count(),5);
  await $('knob-capture').click();
  await $('lens-step').click();
  await $('knob-stops').locator('.kept').last().click();
  await ready();
  assert.equal(await mark.inputValue(),'19');
  await rows([3,4]);
  assert.deepEqual(await page.evaluate(()=>app._knob.inspect),[1,3]);
  await page.setViewportSize({width:760,height:720});
  await page.setViewportSize({width:1280,height:720});
  await ready();
  assert.equal(await mark.inputValue(),'19');
  await rows([3,4]);
  await $('knob-undo').click(); await ready();
  assert(await mark.isHidden());
  await rows([3,4,5]);
  await $('lens-two').click();
  await set(19);
  await $('knob-two').selectOption({label:'Gear Press, Consumes'});
  await ready();
  assert.deepEqual(await page.evaluate(()=>{
    const k=app._knob, target=k.lens.trial;
    const expected=k.map.rows.flatMap(y=>k.map.cols.filter(x=>{
      const v=app._cellRun(x,y).values.get(k.watch);
      return v[17]===target[17] && v[19]===target[19];
    }).map(x=>[x,y]));
    return [JSON.stringify(k.matches)===JSON.stringify(expected),k.two.name];
  }),[true,'Gear Press']);
};
