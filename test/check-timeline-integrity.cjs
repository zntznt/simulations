'use strict';

module.exports = async function checkTimelineIntegrity(page, assert) {
  const pair = await page.evaluate(() => {
    const { diagram, engine, timeline } = window.app;
    app._clearAll();
    const pool = diagram.addNode(new MNode(NodeType.POOL, 220, 140));
    pool.label = 'Bank';
    engine.reset();
    // Build an actual recording just before the first stride change, without
    // making the editor repaint 598 times.
    while (engine.step < 598) {
      engine.step++;
      engine._record();
    }
    app._dockTab('timeline');
    timeline.update();
    const { padL, plotW, maxStep } = timeline._geom;
    const x = step => padL + step / maxStep * plotW;
    timeline._commitSelection(x(17), x(18));
    return timeline._sel;
  });
  assert.deepEqual(pair, { aStep: 17, bStep: 18 });
  const cv = page.locator('#timeline-canvas');
  await cv.press('Escape');
  await page.click('#tl-axis [data-axis=log]');
  assert.equal(await page.inputValue('#tl-scale'), 'log');
  await cv.press('ArrowLeft');
  assert.equal(await page.textContent('#tl-position'), 'Inspect 597');
  assert.equal(await page.locator('#tl-ledger .tl-hot').textContent(), 'Bank');
  assert.match(await page.textContent('#tl-reading'), /Bank.*Step 597/);
  await cv.press('Shift+ArrowLeft');
  assert.match(await page.textContent('#tl-reading'), /Steps 596 to 597/);
  assert.equal(await page.evaluate(() => app.engine.step), 598);
  await cv.press('Escape');
  await cv.press('Home');
  for (let i=0; i<17; i++) await cv.press('ArrowRight');
  await cv.press('Shift+ArrowRight');
  assert.deepEqual(await page.evaluate(() => app.timeline._sel),pair);
  await page.click('#btn-step');
  assert.deepEqual(await page.evaluate(() => [
    app.engine.step, app.engine.history[1].step, app.timeline._sel,
    document.getElementById('tl-compare-info').classList.contains('hidden')
  ]), [599, 2, null, true], 'a dropped endpoint must not be silently replaced');

  const result = await page.evaluate(() => {
    const { timeline: chart, engine } = app;
    const id = app.diagram.nodes.keys().next().value;
    // The branch continues beyond the live record. A missing live reading
    // and an actual zero must not yield the same comparison.
    const sample = (step, value) => ({ step, snap: value == null ? {} : { [id]: value } });
    engine.history = [sample(0, 0), sample(2), sample(4, 3)];
    chart.getBranches = () => [{ id: 'long', name: 'Long', visible: true,
      history: [sample(0, 0), sample(8, 6)] }];
    const hits = [], labels = [];
    chart.onInspect = (_, i) => hits.push(engine.history[i].step);
    const ctx = chart.canvas.getContext('2d'), original = ctx.fillText;
    ctx.fillText = function (text, ...args) {
      labels.push(text);
      return original.call(this, text, ...args);
    };
    chart.update();
    const { padL, plotW, maxStep } = chart._geom;
    const x = step => padL + step / maxStep * plotW;
    for (const s of [0, 2, 4, 7]) chart._inspectAt(x(s), 40);
    chart._commitSelection(x(0), x(7));
    const ghost = chart._sel;
    chart._commitSelection(x(0), x(2));
    chart.update();
    ctx.fillText = original;
    return { hits, ghost, selected: chart._sel, value: labels.find(s => s.startsWith('Bank:')) };
  });
  assert.deepEqual(result.hits, [0, 4], 'no attribution on a missing reading or ghost-only tail');
  assert.equal(result.ghost, null, 'the last live step is not a surrogate for a branch sample');
  assert.deepEqual(result.selected, { aStep: 0, bStep: 2 });
  assert.equal(result.value, 'Bank: 0 → —');
};
