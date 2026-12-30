'use strict';

module.exports = async function checkSweepOrder(page, assert) {
  await page.click('#btn-library');
  await page.click('#lib-tab-templates');
  await page.getByRole('button', { name: 'Load When does the shelf run dry?' }).click();
  await page.click('#guard-confirm');
  await page.click('[data-tab=sweep]');
  await page.selectOption('#mc-sweep-param', 'delivery');
  for (const [k,v] of Object.entries({runs:200, steps:30, seed:'stock', 'sweep-from':5, 'sweep-to':6, 'sweep-count':2})) {
    await page.fill('#mc-' + k, String(v));
  }
  await page.click('#mc-sweep-run');
  await page.locator('.sweep-pair[aria-label^="Sales,"]').click();
  const panel = page.locator('.sweep-detail');
  const marks = panel.locator('.sweep-marks button');
  const slider = panel.locator('input');
  const move = async (index, step, output) => {
    await marks.nth(index).press('Enter');
    assert.equal(await slider.inputValue(), String(step));
    assert.equal(await marks.nth(index).getAttribute('aria-current'), 'step');
    assert.equal(await panel.locator('output').textContent(), 'Step ' + step + ' · ' + output);
  };
  await marks.first().waitFor();
  assert.deepEqual(await marks.allTextContents(), ['18 · Restock: attempt → wait', '21 · Random draw position', '28 · Sales']);
  await move(0, 18, '36 → 36');
  await panel.locator('.sweep-keep').click();
  assert.deepEqual(await page.locator('#experiment-readings .sweep-marks button').allTextContents(), await marks.allTextContents());
  await page.click('#experiments-close');
  await move(1, 21, '42 → 42');
  await panel.getByRole('button', {name:'Replay delivery = 6, run 18'}).click();
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  assert.equal(await page.inputValue('#run-step'), '21');
  await page.selectOption('#run-wire', {label:'Restock → Shelf'});
  assert.match(await page.innerText('#run-why-text'), /goal reached/);
  await page.click('#run-close');
  await move(2, 28, '56 → 55');
  await slider.press('ArrowLeft');
  assert.equal(await panel.locator('[aria-current=step]').count(), 0);

  // A later change in draw position cannot explain an earlier sale.
  await panel.locator('.next').click();
  await marks.first().waitFor();
  assert.match(await panel.locator('.run').textContent(), /Run 35 /);
  assert.deepEqual(await marks.allTextContents(), ['4 · Restock: attempt → wait', '7 · Sales', '25 · Random draw position']);
  await move(1, 7, '14 → 13');
  for (let i = 0; i < 4; i++) await panel.locator('.next').click();
  await marks.first().waitFor();
  assert.match(await panel.locator('.run').textContent(), /Run 95 /);
  assert.match(await panel.locator('.sweep-marks').textContent(), /Random draw positions match through step 30/);
};
