'use strict';

module.exports = async function checkOutcomePreview(page, assert) {
  const model = `economy v1
param reverse = 0
register Water @ 150,180 = "step % 2"
register Pump @ 530,180 = "reverse == 1 ? 1 - Water : Water"`;
  const open = async text => {
    await page.click('#btn-file-menu');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
    await chooser.setFiles({ name: 'pump.econ', mimeType: 'text/plain', buffer: Buffer.from(text) });
  };
  const pump = page.locator('#canvas .node').filter({ hasText: 'Pump' });
  await open(model);
  await pump.waitFor();
  for (let i = 0; i < 4; i++) await page.click('#btn-step');
  await pump.click();
  const snapshot = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),app._undoStack]));
  const before = await snapshot();
  const preview = page.locator('#dock-preview');
  const discard = () => page.getByRole('button', { name: 'Discard', exact: true }).click();
  const check = async step => {
    assert.equal(await page.innerText('#try-outcome option:checked'), '2. Pump');
    assert.equal(await page.inputValue('#try-steps'), String(step));
    assert.match(await page.innerText('.param-preview'), /from reset/i);
  };
  await preview.press('Enter');
  await check(4);
  const slider = page.getByLabel('Try reverse', { exact: true });
  for (let i = 0; i < 10; i++) await slider.press('ArrowRight');
  await page.locator('.param-preview output').filter({ hasText: 'Preview: 1 at step 4' }).waitFor();
  await preview.click();
  assert.equal(await slider.getAttribute('aria-valuetext'), '1');
  await discard();
  assert.equal(await snapshot(), before);
  assert.ok(await pump.evaluate(n => n.classList.contains('selected')));
  const range = page.locator('#tl-range');
  if (!await range.isVisible()) await page.click('[data-tab=timeline]');
  await range.press('ArrowLeft');
  await preview.click();
  await check(3);
  await discard();
  assert.match(await page.innerText('#step-counter'), /Step 3 .*replay/);
  await page.click('#tl-live');
  await page.click('#step-counter');
  await page.fill('#run-steps-count', '1000');
  await page.click('#run-steps-jump');
  await preview.click();
  await check('');
  assert.match(await page.innerText('.param-preview output'), /Choose 1 to 1000/);
  await discard();
  await page.click('#btn-reset');
  await pump.click();
  await preview.click();
  await check(50);
  await discard();
  await open(model.replace('param reverse = 0','').replace('reverse == 1 ? 1 - Water : Water','Water'));
  await page.click('#guard-confirm');
  await pump.click();
  await preview.click();
  assert.equal(await page.locator('#try-outcome').count(), 0);
  assert.match(await page.innerText('#app-toast'), /nothing to turn/);
};
