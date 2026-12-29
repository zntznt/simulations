async function timingPair(page, assert) {
  const before = await page.evaluate(() => {
    const a = window.app;
    a._dismissWelcome();
    a._demoQueue();
    a.diagram.seed = 'comparison-1';
    const data = a.diagram.toJSON();
    localStorage.setItem('sim_library',JSON.stringify([{name:'Desk',data}]));
    a._clearAll();
    a._demoSupplyChain();
    a.diagram.seed = 'comparison-1';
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
  const dia = k => page.locator('[data-dia="' + k + '"]').first();
  assert.ok(await dia('link').isDisabled());
  await turn(1,'5');
  const steps = async (a,b) => {
    for (const [i,t] of [a,b].entries()) await field(i,'step').evaluate((el,n) => {
      el.value = n;
      el.dispatchEvent(new Event('input'));
    }, t);
  };
  await steps(7,5);
  return { before, click, ready, side, field, choose, turn, dia, steps };
}

module.exports = async function checkLinked(page, assert) {
  const { before, click, ready, side, field, choose, turn, dia, steps } = await timingPair(page, assert);
  const values = async () => Promise.all([0,1].map(i => field(i,'value').inputValue()));
  const pair = () => page.evaluate(() => app._comparisonView.session.current.map(x => [x.at,x.baseline,x.trial]));
  const independent = await pair();
  const baselinePlot = () => page.locator('.dia-plot .knob-before').evaluateAll(lines => lines.map(x => x.getAttribute('points')));
  const events = trace => trace.flatMap((v,i) => i && v > trace[i-1] ? [i] : []).slice(0,5);
  assert.deepEqual(independent.map(([,base,trial]) => [events(base)[0], events(trial)]),
    [[7,[10,11,12,13,14]], [5,[8,13,18,23,28]]]);
  await dia('keep').click();
  await dia('link').click();
  await dia('keep').click();
  assert.equal(await page.locator('[data-pair]').count(),2);
  const hold = dia('hold');
  const scale = await baselinePlot();
  await hold.focus();
  await page.keyboard.down('Space');
  assert.deepEqual(await baselinePlot(),scale);
  assert.deepEqual(await values(),['3','2']);
  assert.deepEqual(await pair(),independent);
  await page.keyboard.up('Space');
  assert.deepEqual(await values(),['6','5']);
  await field(0,'base').click();
  await field(1,'base').click();
  await ready();
  const base = await pair();
  assert.ok(await page.evaluate(async () => {
    const s = app._comparisonView.session, [left, right] = s.current;
    const pending = s.preview({...left,value:4}, right);
    const blocked = s.linkedPreview() === null;
    s.cancel();
    return blocked && await pending === null && s.current[0] === left && s.current[1] === right;
  }));
  assert.deepEqual(await page.evaluate(() => app._comparisonView.session.linkedPreview()
    .map(x => [x.at,x.baseline,x.trial])), independent, 'both complete histories, not just two endpoints');
  const checkHold = async () => {
    assert.deepEqual(await values(),['6','5']);
    assert.deepEqual(await pair(),base);
    for (const i of [0,1]) {
      assert.equal(await field(i,'step').inputValue(),String(independent[i][0]));
      assert.equal(await field(i,'tried').textContent(),'0');
    }
  };
  await hold.hover();
  await page.mouse.down();
  await checkHold();
  await hold.evaluate(el => el.dispatchEvent(new PointerEvent('pointercancel', {
    pointerId: app._comparisonView.holding.id, bubbles:true
  })));
  assert.deepEqual(await values(),['3','2']);
  await page.mouse.up();
  await page.mouse.down();
  await checkHold();
  await page.mouse.move(2,2);
  await page.mouse.up();
  assert.deepEqual(await values(),['3','2']);
  await hold.focus();
  await page.keyboard.down('Enter');
  await checkHold();
  await page.keyboard.press('Escape');
  await page.keyboard.up('Enter');
  assert.deepEqual(await values(),['3','2']);
  // A different pair of local cursors must survive a hold unchanged.
  await steps(10,13);
  await hold.focus();
  await page.keyboard.down('Space');
  assert.deepEqual(await Promise.all([0,1].map(i => field(i,'step').inputValue())), ['10','13']);
  assert.deepEqual(await Promise.all([0,1].map(i => field(i,'tried').textContent())), ['1','2']);
  await page.keyboard.up('Space');
  await steps(7,5);
  await page.setViewportSize({width:390,height:844});
  await hold.focus();
  await page.keyboard.down('Space');
  await checkHold();
  await dia('unlink').focus();
  await page.keyboard.up('Space');
  assert.deepEqual(await values(),['3','2']);
  assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth+1));
  await dia('unlink').click();
  assert.ok(await hold.isHidden());
  assert.deepEqual(await pair(),base);
  await page.locator('[data-pair]').last().click();
  assert.ok(await hold.isVisible());
  assert.deepEqual(await pair(),independent);
  await dia('undo').click();
  assert.ok(await hold.isHidden());
  assert.deepEqual(await pair(),base);
  await page.setViewportSize({width:1280,height:720});
  await page.locator('[data-pair]').last().click();
  await choose('listener','Service Desk');
  assert.ok(await hold.isHidden(), 'a new listener cannot reuse a previous trace');
  await page.locator('[data-pair]').last().click();
  assert.ok(await hold.isVisible());
  await field(1,'change').click();
  await click('[data-entry]');
  await ready();
  assert.ok(await hold.isHidden(), 'a new revision does not inherit a link');
  await page.locator('[data-pair]').last().click();
  assert.deepEqual(await pair(),independent);
  assert.ok(await hold.isVisible());
  assert.equal(await page.evaluate(()=>JSON.stringify(app.diagram.toJSON())),before);
};

module.exports.timingPair = timingPair;
