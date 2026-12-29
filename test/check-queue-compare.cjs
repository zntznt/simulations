'use strict';

module.exports = async function checkQueueCompare(page, assert) {
  const id = await page.evaluate(() => {
    const d = app.diagram;
    const add = (type,x,label) => Object.assign(d.addNode(new MNode(type,x,190)),{label});
    const s = add(NodeType.SOURCE,100,'Arrival'), q = add(NodeType.QUEUE,300,'Desk'), out = add(NodeType.DRAIN,500,'Exit');
    Object.assign(q,{processTime:5,servers:1,maxLine:1,patience:0});
    for (const [a,b] of [[s,q],[q,out]]) d.addConnection(new MConnection(a.id,b.id));
    d.seed = 'desk';
    localStorage.setItem('sim_library',JSON.stringify([{name:'Copy',data:d.toJSON()}]));
    app._resetHistory(); app.engine.reset(); app.renderer.render();
    app._knobWatch = q.id;
    app._openKnob(q.id);
    return q.id;
  });
  await page.selectOption('#field-any',id+' maxLine');
  await page.fill('#knob-value','0');
  await page.press('#knob-value','Tab');
  await page.waitForFunction(() => app._played() && app._knob.value === 0);
  await page.evaluate(() => app._stayAt(5));
  await page.click('#listen-metrics [data-measure=balked]');
  const state = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),
    app._undoStack,app._knob.measure,app._knob.at,[...app._knob.tried]]));
  const original = await state();
  const field = key => page.locator('[data-dia="'+key+'"]').first();
  const ready = () => page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  await page.click('#dia-open');
  await page.locator('[data-entry]').first().click();
  await ready();
  assert.equal(await field('listener-label').innerText(),'Turned away · Desk');
  await field('trial').press('Enter');
  await ready();
  const readings = async () => Promise.all(['model','tried'].map(k=>field(k).innerText()));
  assert.deepEqual(await readings(),['3','0']);
  await field('keep').click();
  await page.evaluate(() => {
    window.originalTrace = traceRun;
    traceRun = () => { throw Error('Reran the queue'); };
  });
  const pick = async label => {
    await page.locator('[data-pick=listener]').first().click();
    await field('find').fill(label);
    await field('choices').locator('button').first().press('Enter');
    await ready();
    assert.equal(await field('listener-label').innerText(),label+' · Desk');
  };
  await pick('Gave up');
  assert.deepEqual(await readings(),['0','0']);
  await pick('In system');
  assert.deepEqual(await readings(),['2','5']);
  await page.locator('[data-pair]').first().click();
  assert.deepEqual(await readings(),['3','0']);
  await field('undo').click();
  assert.deepEqual(await readings(),['2','5']);
  await pick('Turned away');
  assert.ok(await page.evaluate(() => {
    traceRun = window.originalTrace;
    delete window.originalTrace;
    const k = app._knob, [a] = app._comparisonView.session.current;
    return [a.baseline,a.trial].every((r,i) => JSON.stringify(r) === JSON.stringify([k.before,k.after][i].losses.get(k.watch).balked));
  }));
  await page.setViewportSize({width:390,height:844});
  const right = page.locator('.dia-side').nth(1);
  await right.locator('[data-pick=listener]').click();
  await right.locator('[data-dia=find]').fill('Turned away');
  await right.locator('[data-dia=choices] button').first().click();
  await ready();
  assert.deepEqual(await readings(),['3','0']);
  assert.equal(await right.locator('[data-dia=model]').innerText(),'3');
  assert.equal(await right.locator('[data-dia=tried]').innerText(),'3');
  assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth+1));
  await field('close').click();
  assert.equal(await state(),original);
};
