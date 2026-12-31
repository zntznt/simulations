'use strict';

async function trialAtReturn(page, assert) {
  const model = require('node:fs').readFileSync(require('node:path').join(__dirname, '../docs/restock.econ'), 'utf8');
  await page.evaluate(async text => {
    const $ = id => document.getElementById(id);
    app._clearAll();
    app.diagram.loadJSON(dslParse(text));
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    app._openMonteCarlo();
    $('mc-runs').value = '110';
    $('mc-steps').value = '50';
    $('mc-seed').value = 'stock';
    await app._runMonteCarlo();
    await app._openRun(app._mcKept.base, app._mcLast, [109], 11);
  }, model);
  await page.selectOption('#run-wire', { index: 1 });
  await page.click('#run-try');
  assert.ok(await page.isDisabled('#run-keep'));
  await page.getByLabel('Trial delivery', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Shelf · Return 36', exact: true }).click();
}

module.exports = async function checkKeepExperiment(page, assert) {
  await trialAtReturn(page, assert);
  const shelf = page.locator('#experiments-list button');
  const sales = page.locator('#experiment-readings > div').filter({ hasText: 'Sales' }).locator('span');
  const state = () => page.evaluate(() => JSON.stringify([app.engine.captureState(), app._undoStack, app._mcLast, localStorage]));
  const before = await state();
  await page.click('#run-keep');
  assert.equal(await page.inputValue('#experiment-scan'), '36');
  assert.match(await page.innerText('#experiment-source'), /seed stock · run 110 · after step 11: delivery 5 → 6/);
  assert.match(await page.innerText('#experiment-readings'), /Restock → Shelf/);
  const at36 = await sales.innerText();
  const why36 = await page.innerText('#experiment-evidence');
  assert.equal(at36, '67 → 69');
  // The kept prediction and its evidence survive a new model and batch.
  const held = page.locator('#experiment-observations');
  await held.getByRole('button', { name: 'Compare observations…' }).click();
  const [picker] = await Promise.all([page.waitForEvent('filechooser'),
    held.getByRole('button', { name: 'Sales', exact:true }).click()]);
  await picker.setFiles({name:'actual.json', mimeType:'application/json',
    buffer:Buffer.from('[{"step":36,"sales":67},{"step":50,"sales":95}]')});
  await held.getByRole('radio', {name:'sales', exact:true}).check();
  await held.getByRole('button', { name:'Compare', exact:true }).click();
  assert.match(await held.innerText(), /Observed 67 · Original 67 · Trial 69/);
  await page.fill('#experiment-name', 'Shelf meets again');
  await page.click('#experiment-end');
  assert.equal(await sales.innerText(), '93 → 95');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#run-scan'), '36');
  await page.click('#run-keep');
  assert.equal(await shelf.count(), 1);
  await page.click('#experiments-close');
  assert.equal(await state(), before);
  await page.locator('#run-scan').press('End');
  await page.click('#run-keep');
  assert.equal(await shelf.count(), 2);
  await page.click('#experiments-close');
  await page.click('#run-return');
  await page.fill('#run-no','1');
  await page.press('#run-no','Enter');
  await page.waitForFunction(() => app._runView.ready && app._runView.run.index === 0);
  await page.click('#run-close');
  await page.evaluate(async () => {
    app._hideModal('mc-overlay');
    app.diagram.params.delivery = 9;
    app._commit();
    app._openMonteCarlo();
    document.getElementById('mc-runs').value = '5';
    document.getElementById('mc-seed').value = 'other';
    await app._runMonteCarlo();
  });
  const changed = await state();
  await page.click('#mc-kept');
  assert.equal(await page.inputValue('#experiment-scan'), '50');
  assert.notEqual(await page.innerText('#experiment-evidence'), why36);
  await shelf.filter({ hasText: 'Shelf meets again' }).click();
  assert.equal(await page.innerText('#experiment-evidence'), why36);
  assert.equal(await page.inputValue('#experiment-scan'), '36');
  assert.equal(await sales.innerText(), at36);
  await page.click('#experiment-end');
  assert.equal(await sales.innerText(), '93 → 95');
  await page.click('#experiment-moment');
  assert.equal(await sales.innerText(), at36);
  assert.match(await held.innerText(), /Observed 67 · Original 67 · Trial 69/);
  await held.getByRole('button', { name:'Original first difference at step 50' }).click();
  assert.match(await held.innerText(), /Observed 95 · Original 93 · Trial 95/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.locator('#experiments-modal').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#experiment-remove');
  await page.click('#guard-cancel');
  assert.equal(await shelf.count(), 2);
  for (const n of [1, 0]) {
    await page.click('#experiment-remove');
    await page.click('#guard-confirm');
    assert.equal(await shelf.count(), n);
  }
  assert.ok(await page.isHidden('#mc-kept'));
  assert.equal(await state(), changed);
};
