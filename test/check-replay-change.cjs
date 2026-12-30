'use strict';

module.exports = async function checkReplayChange(page, assert) {
  const model = require('node:fs').readFileSync(require('node:path').join(__dirname, '../docs/restock.econ'), 'utf8');
  await page.evaluate(async text => {
    const $ = id => document.getElementById(id);
    app._clearAll();
    app.diagram.loadJSON(dslParse(text));
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    app._openMonteCarlo();
    $('mc-runs').value = '200';
    $('mc-steps').value = '50';
    $('mc-seed').value = 'stock';
    await app._runMonteCarlo();
  }, model);
  await page.locator('#mc-outcomes tbody tr').filter({ hasText: 'Sales' }).locator('button').first().click();
  await page.selectOption('#mc-at', '11');
  const selection = await page.innerText('#mc-selection');
  const open = async () => {
    await page.click('#mc-open-run');
    await page.waitForFunction(() => app._runView.ready);
    assert.equal(await page.inputValue('#run-no'), '110');
    assert.equal(await page.inputValue('#run-step'), '11');
  };
  await open();
  await page.selectOption('#run-wire', { index: 1 });
  const state = () => page.evaluate(() => {
    const v = app._runView;
    return JSON.stringify([app.engine.captureState(), app._undoStack, v.run.engine.captureState(), v.wire, v.at, v.renderer._scale, v.renderer._panX, v.renderer._panY]);
  });
  const original = await state();
  const value = page.getByLabel('Trial delivery', { exact: true });
  const row = name => page.locator('#run-readings > div').filter({ hasText: name });
  const read = name => row(name).locator('span').innerText();
  await page.click('#run-try');
  await value.fill('6');
  await page.waitForSelector('#run-result:visible');
  assert.equal(await read('Sales'), '93 → 95');
  await row('Restock').getByText('Split 13').click();
  assert.equal(await read('Restock'), '5 → 6');
  await page.locator('#run-scan').press('ArrowLeft');
  assert.equal(await read('Restock'), '5 → 5');
  await row('Sales').getByText('Split 27').click();
  assert.equal(await page.inputValue('#run-scan'), '27');
  await row('Shelf').filter({ hasNotText: 'Restock' }).getByText('Return 36').click();
  assert.equal(await read('EmptySteps'), '3 → 2');
  assert.equal(await row('Shelf').filter({ hasNotText: 'Restock' }).locator('span').innerText(), '0 → 0');
  await page.selectOption('#run-wire', { index: 2 });
  assert.ok(await row('Shelf → Sales').isVisible());
  await value.fill('5');
  assert.ok(await page.locator('#run-result').isHidden());
  await page.click('#run-return');
  assert.equal(await state(), original);
  await page.click('#run-try');
  await value.fill('6');
  await page.click('#run-close');
  assert.equal(await page.innerText('#mc-selection'), selection);
  await open();
  assert.ok(await page.locator('#run-change').isHidden());
  await page.locator('#run-range').press('End');
  await page.waitForFunction(() => document.getElementById('run-try').disabled);
  await page.click('#run-back');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#run-try');
  await value.fill('6');
  await page.waitForSelector('#run-result:visible');
  assert.equal(await page.inputValue('#run-scan'), '50');
  assert.ok(await page.locator('#run-change').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#run-return');

  // A broken restore must not silently compare against a different future.
  await page.click('#run-try');
  await page.evaluate(() => {
    const run = app._runView.run, capture = run.engine.captureState.bind(run.engine);
    run.engine.captureState = () => ({ ...capture(), rng: 42 });
  });
  await value.fill('6');
  await page.waitForFunction(() => document.getElementById('run-progress').textContent.includes('did not match'));
  assert.ok(await page.locator('#run-result').isHidden());
};
