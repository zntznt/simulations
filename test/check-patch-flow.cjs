'use strict';

module.exports = async function checkPatchFlow(page, assert) {
  const $ = id => page.locator('#' + id);
  const { pass, scrap, shipping } = await page.evaluate(() => {
    app._demoFactory();
    app.diagram.seed = 'perf';
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    const node = name => [...app.diagram.nodes.values()].find(n => n.label === name).id;
    const wire = name => [...app.diagram.connections.values()].find(c =>
      c.sourceId === node('QC Sorter') && c.targetId === node(name)).id;
    document.getElementById('knob-steps').value = '80';
    const shipping = node('Shipping'), scrap = wire('Scrap Bin');
    app._knobWatch = shipping;
    app._openKnob(scrap);
    Object.assign(app._knob, { patchOpen: true, routeId: scrap });
    app._patchRoute(scrap, shipping);
    app._stayAt(21);
    return { pass: wire('Shipping'), scrap, shipping };
  });
  const model = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]));
  const original = await model();
  const ready = () => page.waitForFunction(() => {
    const k = app._knob;
    return app._played() && k.flow?.key === k.flowKey && k.routeTable?.runs[1]
      && document.getElementById('patch-moved').textContent !== 'Measuring…';
  });
  const cursor = () => page.evaluate(() => {
    const k = app._knob;
    return [k.wire, k.routeId, k.watch, k.at, k.jumps.length];
  });
  await ready();
  await $('knob-flow-on').click();
  await $('knob-wire').selectOption(pass);
  await ready();
  assert.deepEqual(await cursor(), [pass, scrap, shipping, 21, 0]);
  assert.equal(await $('patch-moved').textContent(), 'Moved 9 → 9');
  assert.equal(await $('patch-step').textContent(), 'Step 21 · 1 → 1');
  assert.match(await $('knob-flow-said').textContent(), /Moved 46 → 46.*Step 21: 1 → 1/);
  await $('patch-cut').click();
  await ready();
  assert.equal(await $('patch-moved').textContent(), 'Moved 9 → absent');
  assert.equal(await $('patch-step').textContent(), 'Step 21 · 1 → absent');
  assert.match(await $('knob-flow-said').textContent(), /Moved 46 → 55.*Step 21: 1 → 2/);
  await $('patch-readings').scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(() => document.getElementById('knob-chart').getBoundingClientRect().bottom <= innerHeight));
  assert.match(await $('patch-flow').innerText(), /QC Sorter → Shipping[\s\S]*Moved 46 → 55 · Step 21 · 1 → 2/);
  await page.evaluate(() => app._stayAt(27));
  await $('knob-first').click();
  assert.deepEqual(await cursor(), [pass, scrap, shipping, 21, 1]);
  for (let i = 0; i < 2; i++) {
    await $('knob-flow-on').click();
    await ready();
    assert.deepEqual(await cursor(), [pass, scrap, shipping, 21, 1]);
  }
  await $('knob-back').press('Enter');
  assert.deepEqual(await cursor(), [pass, scrap, shipping, 27, 0]);
  await $('knob-first').click();
  await $('knob-flow-on').click();
  await ready();
  await page.evaluate(() => app._stayAt(12));
  await $('knob-flow-on').click();
  await ready();
  assert.deepEqual(await cursor(), [pass, scrap, shipping, 12, 1]);
  await $('knob-back').press('Enter');
  assert.deepEqual(await cursor(), [pass, scrap, shipping, 27, 0]);
  await $('patch-restore').click();
  await ready();
  assert.equal(await $('patch-moved').textContent(), 'Moved 9 → 9');
  await $('patch-alternate').click();
  await ready();
  await page.evaluate(() => app._stayAt(0));
  assert.equal(await $('patch-step').textContent(), 'Step 0 · reset → reset');
  // The Original route card includes the staged weight. The model baseline must not.
  await $('knob-value').fill('9');
  await $('knob-value').press('Tab');
  await ready();
  const changed = await page.evaluate(() => {
    const k = app._knob;
    return k.routeTable.runs[1].moved.reduce((a, b) => a + b, 0);
  });
  assert.notEqual(changed, 9);
  assert.equal(await $('patch-moved').textContent(), 'Moved 9 → ' + changed);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => !app._wide && app._knob.patchFlow == null);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => app._wide && app._knob.patchFlow);
  await ready();
  assert.equal(await $('patch-moved').textContent(), 'Moved 9 → ' + changed);
  await page.evaluate(() => {
    for (const id of ['patch-cut', 'patch-restore', 'patch-alternate']) document.getElementById(id).click();
  });
  await ready();
  assert.equal(await $('patch-moved').textContent(), 'Moved 9 → ' + changed);
  await $('knob-wire').selectOption(scrap);
  await ready();
  assert.equal(await page.evaluate(() => app._knob.patchFlow == null), true);
  assert.ok(await $('patch-flow').isHidden());
  assert.equal(await model(), original);
};
