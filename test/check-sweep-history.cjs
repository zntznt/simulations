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
  await inspect();
  await panel.locator('.sweep-marks button').last().click();
  await check(false, 4);
  // Always draw six; count the last only at the higher setting.
  await page.locator('#canvas .node').filter({hasText:'successes'}).first().click();
  const formula = page.getByPlaceholder('e.g. growth_rate * size');
  await formula.fill('binomial(5, hits / sides) + (dice - 5) * binomial(1, hits / sides)');
  await formula.press('Tab');
  await check(true, 4);
  await inspect();
  await check(false, 10);
  await page.click('#btn-undo');
  await check(true, 10);
  await panel.getByRole('button', {name:'Replay dice = 5, run 5'}).click();
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  assert.ok(await page.isVisible('#run-old'));
  await page.click('#run-close');
  await page.click('#btn-redo');
  await check(false, 10);
  await page.click('#btn-undo');
  await inspect();
  await check(false, 10);
  assert.match(await panel.locator('.run').textContent(), /^Run 7 /);
};
