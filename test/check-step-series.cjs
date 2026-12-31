'use strict';

module.exports = async function checkStepSeries(page, assert) {
  await page.evaluate(() => { app._clearAll(); app._closeFeature(); });
  const open = async () => {
    if (!await page.locator('#props-content .var-add-btn').first().isVisible())
      await page.click('#diagram-rail [data-feature="vars"]');
  };
  await open();
  await page.getByRole('button', {name:'+ Add step series', exact:true}).click();
  const editor = page.getByLabel('Step series · ? for missing');
  const read = key => page.locator('#props-content .sim-meta-row').filter({hasText:key}).locator('b').textContent();
  const rows = 'step count cost\n1 0 12\n3 6 ?';
  await editor.fill(rows); await editor.blur();
  assert.equal(await read('Step'), '0 · no row');
  await editor.fill(rows + '\n3 9 1'); await editor.blur();
  assert.equal(await editor.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.evaluate(() => app.diagram.customVars[0].rows.length), 2);
  await editor.fill(rows); await editor.blur();
  assert.equal(await page.evaluate(() => app._hasRandomness()), false);
  await page.click('#btn-step');
  assert.equal(await read('Visits_count'), '0');
  await page.click('#btn-step');
  assert.equal(await read('Step'), '2 · no row');
  assert.equal(await read('Visits_count'), '—');
  await page.click('#btn-step');
  assert.equal(await read('Visits_cost'), 'Missing');
  assert.equal(await read('Visits_count'), '6');
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await read('Visits_cost'), '12');
  await page.evaluate(() => app._exitScrub());
  assert.equal(await read('Visits_cost'), 'Missing');
};
