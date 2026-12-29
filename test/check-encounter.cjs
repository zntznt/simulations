'use strict';

module.exports = async function checkEncounter(page, assert, phone = false) {
  const $ = id => page.locator('#' + id);
  const press = id => phone ? $(id).tap() : $(id).click();
  await press('welcome-economy');
  for (let i = 0; i < 4; i++) await press('tour-next');
  await press('btn-run');
  await press('tour-next');
  assert.ok(await $('tour-fieldwork').isVisible(), 'economy tour offers Fieldwork');
  await page.waitForFunction(() => app.engine.step > 0);
  const ids = await page.evaluate(() => {
    const nodes = [...app.diagram.nodes.values()];
    const id = name => nodes.find(n => n.label === name).id;
    const energy = id('Energy'), play = id('Play Level'), wins = id('Levels Cleared');
    const wire = [...app.diagram.connections.values()].find(c => c.sourceId === energy && c.targetId === play);
    return { energy, play, wins, wire: wire.id };
  });
  // Record the live state at activation, not a tick earlier.
  await page.evaluate(() => {
    document.getElementById('tour-fieldwork').addEventListener('click', () => {
      window.atEntry = JSON.stringify([app.diagram.toJSON(), app._undoStack.length,
        app.engine.step, app.engine.history.length]);
    }, { capture: true, once: true });
  });
  if (phone) await press('tour-fieldwork');
  else {
    await page.keyboard.press('Tab');
    const tick = await page.evaluate(() => app.engine.step);
    await page.waitForFunction(t => app.engine.step > t, tick);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tour-fieldwork');
    await page.keyboard.press('Enter');
  }
  const ready = () => page.waitForFunction(() => app._played());
  await ready();
  assert.deepEqual(await page.evaluate(() => {
    const k = app._knob;
    return [app._tour, app.engine.running, app.engine.step > 0, document.activeElement.id,
      k.id, k.key, k.value, k.watch, k.tried.size];
  }), [null, false, true, 'knob-range', ids.wire, 'rate', 6, ids.energy, 0]);
  const state = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app._undoStack.length,
    app.engine.step, app.engine.history.length]));
  const original = await state();
  assert.equal(original, await page.evaluate(() => window.atEntry));
  const first = () => page.evaluate(() => {
    const k = app._knob, base = k.before.values.get(k.watch);
    return k.after.values.get(k.watch).findIndex((v, i) => v !== base[i]);
  });
  await $('knob-range').press('ArrowLeft');
  await ready();
  assert.equal(await first(), 1);
  if (phone) await $('knob-watch').selectOption(ids.wins);
  else await page.locator('[data-id="' + ids.wins + '"]').first().click();
  await ready();
  assert.deepEqual(await page.evaluate(() => {
    const k = app._knob;
    return [k.id, k.key, k.value, k.watch];
  }), [ids.wire, 'rate', 5, ids.wins]);
  assert.equal(await first(), 2);
  await $('knob-range').press('ArrowRight');
  await ready();
  assert.equal(await first(), -1);
  assert.equal(await state(), original);

  // A second visit must not replace a trial, even after its listener changes.
  await page.evaluate(({ wire, wins }) => {
    app._closeKnob();
    app._startTour('economy');
    app._openKnob(wire, true, { key: 'rate', watch: wins });
    app._tour.idx = app._tour.steps.length - 1;
    app._renderTourStep();
  }, ids);
  await $('knob-range').press('ArrowLeft');
  await ready();
  assert.equal(await $('tour-fieldwork').textContent(), 'Resume Fieldwork');
  await press('tour-fieldwork');
  assert.deepEqual(await page.evaluate(() => [app._knob.watch, app._knob.value]), [ids.wins, 5]);
  await page.evaluate(() => app._closeKnob());

  // Capture IDs once, then make label lookup unreliable.
  const reopen = () => page.evaluate(() => {
    app._startTour('economy');
    app._tour.idx = app._tour.steps.length - 1;
    app._renderTourStep();
  });
  await reopen();
  await page.evaluate(({ energy, wins }) => {
    app.diagram.nodes.get(energy).label = 'Renamed';
    app.diagram.nodes.get(wins).label = 'Energy';
  }, ids);
  await press('tour-fieldwork');
  await ready();
  assert.deepEqual(await page.evaluate(() => [app._knob.watch, app._knob.id]), [ids.energy, ids.wire]);
  await page.evaluate(({ energy, wins }) => {
    app._closeKnob();
    app.diagram.nodes.get(energy).label = 'Energy';
    app.diagram.nodes.get(wins).label = 'Levels Cleared';
  }, ids);
  await reopen();
  await press('tour-next');
  assert.ok(await page.evaluate(() => !app._tour && !app._knob));
  await reopen();
  await page.evaluate(id => app.diagram.connections.delete(id), ids.wire);
  await press('tour-fieldwork');
  assert.ok(await page.evaluate(() => !app._tour && !app._knob));
};
