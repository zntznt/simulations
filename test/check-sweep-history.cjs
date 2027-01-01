'use strict';

module.exports = async function checkSweepHistory(page, assert) {
  await page.click('#btn-library');
  await page.click('#lib-tab-templates');
  await page.getByRole('button', {name:'Load Dice Pool', exact:true}).click();
  await page.click('#guard-confirm');
  await page.click('[data-tab=sweep]');
  await page.selectOption('#mc-sweep-param', 'dice');
  for (const [key,value] of Object.entries({runs:200, steps:10, seed:'pool', 'sweep-from':5, 'sweep-to':6, 'sweep-count':2})) {
    await page.fill('#mc-' + key, String(value));
  }
  const panel = page.locator('.sweep-detail');
  const check = async (stale, step) => {
    assert.equal(await page.locator('#mc-outdated').isVisible(), stale);
    assert.equal(await panel.locator('.sweep-stale').isVisible(), stale);
    assert.equal(await panel.locator('input').inputValue(), String(step));
    assert.equal(await page.inputValue('#mc-sweep-to'), '6');
  };
  const inspect = async () => {
    await page.click('#mc-sweep-run');
    await page.locator('.sweep-pair[aria-label^="twoPlus,"]').click();
    await panel.locator('input').waitFor();
  };
  const source = page.locator('#experiment-source'), shelf = page.locator('#experiments-list button');
  const differs = async stale => assert.equal(/Model differs from the canvas/.test(await source.innerText()), stale);
  const keep = async (name, stale) => {
    await panel.locator('.sweep-keep').click();
    await page.fill('#experiment-name', name);
    await differs(stale);
    await page.click('#experiments-close');
  };
  const openShelf = async () => {
    await page.click('[data-tab=batch]');
    await page.click('#mc-kept');
  };
  const view = async expected => {
    await openShelf();
    for (const [name, stale] of Object.entries(expected)) {
      await shelf.filter({hasText:name}).click();
      assert.equal(await page.inputValue('#experiment-name'), name);
      await differs(stale);
    }
    await page.click('#experiments-close');
    await page.click('[data-tab=sweep]');
  };
  await inspect();
  await panel.locator('.sweep-marks button').last().click();
  await check(false, 4);
  await keep('Before edit', false);
  // Always draw six; count the last only at the higher setting.
  await page.locator('#canvas .node').filter({hasText:'successes'}).first().click();
  const formula = page.getByPlaceholder('e.g. growth_rate * size');
  await formula.fill('binomial(5, hits / sides) + (dice - 5) * binomial(1, hits / sides)');
  await formula.press('Tab');
  await check(true, 4);
  // Kept after the edit, but measured on the model from before it.
  await panel.locator('.sweep-marks button').first().click();
  await keep('Kept late', true);
  await inspect();
  await check(false, 10);
  await keep('After edit', false);
  await view({'Before edit':true, 'Kept late':true, 'After edit':false});
  await page.click('#btn-undo');
  await check(true, 10);
  await view({'Before edit':false, 'Kept late':false, 'After edit':true});
  await panel.getByRole('button', {name:'Replay dice = 5, run 5'}).click();
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  assert.ok(await page.isVisible('#run-old'));
  await page.click('#run-close');
  await page.click('#btn-redo');
  await check(false, 10);
  await view({'Before edit':true, 'Kept late':true, 'After edit':false});
  await page.click('#btn-undo');
  await inspect();
  await check(false, 10);
  assert.match(await panel.locator('.run').textContent(), /^Run 7 /);
  // The file has measurements only, so even one that matches is not verified.
  await openShelf();
  await shelf.filter({hasText:'Before edit'}).click();
  await differs(false);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#experiment-save')]);
  const buffer = require('node:fs').readFileSync(await download.path());
  assert.deepEqual(Object.keys(JSON.parse(buffer)).sort(), ['counts', 'decision', 'drawStep', 'drawsMatched', 'ends',
    'format', 'horizon', 'model', 'moment', 'name', 'origin', 'parameter', 'paths', 'reading', 'recorded', 'run',
    'runs', 'seed', 'settings', 'version']);
  await page.click('#experiments-close');
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:download.suggestedFilename(), mimeType:'application/json', buffer});
  await source.filter({hasText:'Source model not verified'}).waitFor();
  await differs(false);
};
