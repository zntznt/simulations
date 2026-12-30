'use strict';

module.exports = async function checkTrialEntry(page, assert) {
  const dia = key => page.locator('[data-dia="' + key + '"]').first();
  const ready = () => page.waitForSelector('#diagrams[data-view=pair][aria-busy=false]');
  const open = async () => {
    await page.click('#dia-open');
    await page.locator('[data-entry]').first().click();
    await ready();
  };
  const ref = await page.evaluate(() => {
    app._demoQueue();
    localStorage.setItem('sim_library', JSON.stringify([{ name: 'Desk', data: app.diagram.toJSON() }]));
    app._clearAll();
    app._demoSupplyChain();
    app.engine.reset();
    app.renderer.render();
    const id = name => [...app.diagram.nodes.values()].find(n => n.label === name).id;
    app._knobWatch = id('Market');
    app._openKnob(id('Shipping'));
    return id('Shipping') + ' delay';
  });
  await page.selectOption('#field-any', ref);
  await page.fill('#knob-value', '6');
  await page.press('#knob-value', 'Tab');
  await page.waitForFunction(() => app._played() && app._knob.value === 6);
  await page.evaluate(() => app._stayAt(7));
  const state = () => page.evaluate(() => {
    const k = app._knob;
    return JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack, k.watch, k.at, [...k.tried]]);
  });
  const before = await state();
  await open();
  assert.equal(await dia('value').inputValue(), '3');
  assert.ok(await dia('trial').isVisible(), 'Canvas offers the staged turn');
  assert.match(await dia('trial').innerText(), /6/);
  assert.ok(await page.locator('[data-dia=trial]').nth(1).isHidden());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => !app._wide);
  assert.ok(await dia('trial').evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1));
  await dia('trial').press('Enter');
  await ready();
  assert.equal(await dia('value').inputValue(), '6');
  assert.equal(await dia('step').inputValue(), '7');
  assert.equal(await dia('model').innerText(), '1');
  assert.equal(await dia('tried').innerText(), '0');
  assert.ok(await page.evaluate(() => {
    const k = app._knob, [a] = app._comparisonView.session.current;
    return JSON.stringify([a.baseline, a.trial]) === JSON.stringify([k.before.values.get(k.watch), k.after.values.get(k.watch)]);
  }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => app._wide);
  await dia('keep').click();
  await dia('base').click();
  await ready();
  await page.locator('[data-pair]').first().click();
  assert.equal(await dia('value').inputValue(), '6');
  await dia('undo').click();
  assert.equal(await dia('value').inputValue(), '3');
  await dia('close').click();
  assert.equal(await state(), before);

  // Don't present a partial copy of the trial, even with the correct control active.
  const guarded = await page.evaluate(() => {
    const view = app._comparisonView, k = app._knob, left = view.session.current[0];
    const extra = new Map(k.tried).set('other', { id: 'other', key: 'start', value: 1 });
    return [{ tried: extra }, { measure: 'lost' }, { sample: 0 }, { modelKey: 'stale' },
      { response: { peek: 0 } }, { after: null }].every(change =>
        view.fieldworkTrial({ ...k, ...change }, left) == null);
  });
  assert.ok(guarded);

  await page.evaluate(() => app._comparisonView.close());
  await page.click('#knob-map-on');
  await page.fill('#knob-value2', '7');
  await page.press('#knob-value2', 'Tab');
  await page.waitForFunction(() => app._played() && app._knob.tried.size === 2);
  const both = await state();
  await open();
  assert.ok(await dia('trial').isHidden());
  assert.equal(await dia('trial-note').innerText(), '2 edits not copied');
  assert.ok(await dia('trial-note').evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth));
  await dia('close').press('Enter');
  assert.equal(await state(), both);

  // Other staged changes cannot be represented by a one-control trial.
  await page.evaluate(() => {
    app._comparisonView.close();
    const k = app._knob;
    const other = [...k.all.values()].find(c => c.key === 'rate' && c.value > 0);
    app._patchRoute(other.id, null);
  });
  await page.waitForFunction(() => app._played());
  await open();
  assert.ok(await dia('trial').isHidden());
  assert.ok(await dia('trial-note').isVisible());
  assert.equal(await dia('trial-note').innerText(), 'Patch in Fieldwork');
  assert.equal(await dia('value').inputValue(), '3');
};
