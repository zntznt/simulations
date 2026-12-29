module.exports = async function checkComparisonUI(page, assert) {
  const before = await page.evaluate(() => {
    const a = window.app;
    a._dismissWelcome();
    a._demoQueue();
    const data = a.diagram.toJSON();
    localStorage.setItem('sim_library',JSON.stringify([{name:'Desk',data}]));
    a._clearAll();
    a._demoSupplyChain();
    a.engine.reset();
    a.renderer.render();
    const id = name => [...a.diagram.nodes.values()].find(n=>n.label===name).id;
    a._knobWatch = id('Market');
    a._openKnob(id('Shipping'));
    return JSON.stringify(a.diagram.toJSON());
  });
  const click = q => page.locator(q).first().click();
  const ready = () => page.waitForSelector('#diagrams[data-view="pair"][aria-busy="false"]');
  const side = i => page.locator('.dia-side').nth(i);
  const field = (i,k) => side(i).locator('[data-dia="'+k+'"]');
  const choose = async (kind, text) => {
    await side(1).locator('[data-pick="'+kind+'"]').click();
    await field(1,'find').fill(text);
    await field(1,'choices').locator('button').first().click();
    await ready();
  };
  if (await page.evaluate(()=>app._wide)) {
    assert(await page.evaluate(()=>{
      const el = document.getElementById('dia-open'), r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }), 'Compare is visible before horizontal scrolling');
  }
  await click('#dia-open');
  await click('[data-entry]');
  await ready();
  await choose('setting','Process time');
  await choose('listener','Served');
  const turn = async (i,v) => {
    const input = field(i,'value');
    await input.fill(v);
    await input.press('Tab');
    await ready();
    assert.equal(await input.inputValue(),v);
  };
  await side(0).locator('[data-pick="setting"]').click();
  await field(0,'find').fill('Delay steps');
  await field(0,'choices').locator('button').first().click();
  await ready();
  await turn(0,'6');
  await field(0,'first').click();
  await ready();
  assert.equal(await field(0,'step').inputValue(),'7');
  await click('[data-dia=keep]');
  // The same two lines meet, then immediately diverge again. A keyboard
  // user can follow that sequence without moving the other diagram.
  await turn(1,'3');
  const jump = field(1,'first');
  assert.equal(await jump.textContent(),'First Δ 4');
  await jump.focus();
  await page.keyboard.press('Enter');
  await ready();
  for (const [label,step,delta] of [['Return 5','5','Δ 0'],['Split 6','6','Δ -1']]) {
    assert.equal(await jump.textContent(),label);
    assert(await jump.evaluate(b=>b===document.activeElement),'Lost jump focus');
    await page.keyboard.press('Enter');
    await ready();
    assert.equal(await field(1,'step').inputValue(),step);
    assert.equal(await field(1,'gap').textContent(),delta);
    assert.equal(await field(0,'step').inputValue(),'7');
    await click('[data-dia=keep]');
    await jump.focus();
  }
  // Identical settings and trial values, but one observation agrees and one splits.
  const stops = page.locator('[data-pair]');
  assert.deepEqual(await stops.nth(1).locator('span').allTextContents(),['1→0 @7','1→1 @5']);
  assert.deepEqual(await stops.nth(2).locator('span').allTextContents(),['1→0 @7','2→1 @6']);
  assert.match(await stops.nth(2).getAttribute('aria-label'),/Served.*step 6.*2 → 1/);
  const cursor = field(1,'step'), plot = field(1,'plot');
  const lines = await page.locator('.dia-plot polyline').elementHandles();
  await cursor.press('Shift+ArrowRight');
  assert.equal(await cursor.inputValue(),'14');
  await cursor.press('Shift+ArrowLeft');
  assert.equal(await cursor.inputValue(),'6');
  assert.match(await cursor.getAttribute('aria-valuetext'), /Served, step 6 .*Model 2, Tried 1, difference -1/);
  const box = await plot.boundingBox();
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width*0.8, box.y + box.height/2);
  assert.equal(await cursor.inputValue(),'40');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await cursor.inputValue(),'6');
  assert.equal(await field(0,'step').inputValue(),'7');
  assert.equal(await stops.nth(2).getAttribute('aria-current'),'true');
  for (const line of lines) assert(await line.evaluate(el=>el.isConnected),'Scrubbing rebuilt a measured line');
  await field(1,'step').press('ArrowLeft'); await ready();
  assert.equal(await stops.nth(1).getAttribute('aria-current'),'true');
  await click('[data-dia=keep]');
  assert.equal(await stops.count(),3,'Duplicate stop after scrubbing back');
  await field(1,'step').press('ArrowRight'); await ready();
  assert.equal(await stops.nth(2).getAttribute('aria-current'),'true');
  assert(await stops.nth(2).evaluate(el=>{
    const r=el.getBoundingClientRect(), box=el.closest('ol').getBoundingClientRect();
    return r.left >= box.left - 1 && r.right <= box.right + 1;
  }), 'The active stop should show both readings');
  await click('[data-pair]');
  assert.equal(await jump.isVisible(),false);
  await click('[data-dia=undo]');
  assert.equal(await field(1,'step').inputValue(),'6');
  assert.equal(await jump.textContent(),'Return 14');
  await turn(1,'5');
  const setting = side(1).locator('[data-pick=setting]');
  await setting.click();
  await field(1,'choices').locator('[aria-pressed=true]').click();
  await ready();
  assert.equal(await field(1,'value').inputValue(),'5','Reselecting the active setting reset the trial');
  await setting.click();
  await click('[data-pair]');
  assert.equal(await setting.getAttribute('aria-expanded'),'false');
  assert(await field(1,'plot').isVisible(),'Picker still covers recalled reading');
  assert.equal(await field(1,'value').inputValue(),'2');
  await click('[data-dia=undo]');
  assert.equal(await field(1,'value').inputValue(),'5');
  assert.equal(await page.evaluate(()=>JSON.stringify(app.diagram.toJSON())),before);
  const size = await page.locator('#diagrams').evaluate(n=>[n.clientWidth,n.scrollWidth,n.clientHeight]);
  assert(size[0]>0 && size[1]<=size[0]+1 && size[2]>0, String(size));
  // A valid Library snapshot can still fail while running. Keep the old
  // readings available until a replacement succeeds on both sides.
  await page.evaluate(() => {
    const next = structuredClone(app.diagram.toJSON());
    next.seed = 'replacement';
    localStorage.setItem('sim_library',JSON.stringify([{name:'New chain',data:next}]));
  });
  await field(1,'change').click();
  await page.evaluate(async () => {
    const original = traceRun;
    try {
      traceRun = function* (base,...args) {
        if (base.seed === 'replacement') throw Error('test run stopped');
        return yield* original(base,...args);
      };
      await app._comparisonView.choose(app._getLibrary()[0]);
    } finally { traceRun = original; }
  });
  assert.equal(await page.locator('[data-pair]').count(),3,'Lost a kept comparison on failed replacement');
  assert.match(await page.locator('[data-dia=chooser-error]').textContent(),/test run stopped/);
  await click('[data-dia=back]');
  await ready();
  assert.equal(await field(1,'value').inputValue(),'5');
  await field(1,'change').click();
  await page.evaluate(async () => {
    const v = app._comparisonView, pending = v.choose(app._getLibrary()[0]);
    v.el('back').click();
    await pending;
  });
  await ready();
  assert.equal(await field(1,'name').textContent(),'Desk');
  // The right-hand Change button must leave even an unkept Canvas trial intact.
  await turn(0,'8');
  const canvas = () => page.evaluate(() => app._comparisonView.session.current[0]);
  const anchor = await canvas();
  await field(1,'change').click();
  await click('[data-entry]');
  await ready();
  assert.equal(await field(1,'name').textContent(),'New chain');
  assert.deepEqual(await canvas(), anchor, 'Replacing the Library diagram reset the Canvas trial');
  assert.equal(await field(0,'value').inputValue(),'8');
  assert.equal(await field(0,'step').inputValue(),'7');
  await page.evaluate(()=>localStorage.setItem('sim_library','[]'));
  await click('[data-pair]');
  assert.equal(await field(1,'name').textContent(),'Desk');
  assert.equal(await field(1,'value').inputValue(),'2');
  assert.equal(await field(0,'step').inputValue(),'7');
  await turn(1,'4');
  await click('[data-dia=undo]');
  assert.equal(await field(1,'name').textContent(),'New chain');
  assert.equal(await page.evaluate(()=>JSON.stringify(app.diagram.toJSON())),before);
  assert.deepEqual(await canvas(), anchor, 'Undo must recover the unkept trial');
  await click('[data-dia=close]');
  await click('#dia-open');
  await ready();
};
