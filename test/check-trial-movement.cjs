'use strict';

module.exports = async function checkTrialMovement(page, assert) {
  await page.click('#btn-library');
  await page.click('#lib-tab-templates');
  await page.getByRole('button', { name: 'Load Business Cycle', exact: true }).click();
  await page.click('#guard-confirm');
  await page.locator('#canvas').click({ position: { x: 18, y: 90 } });
  const seed = page.getByPlaceholder('random each run');
  await seed.fill('effect');
  await seed.press('Tab');
  await page.click('#btn-reset');
  await page.click('#step-counter');
  await page.fill('#run-steps-count', '40');
  await page.click('#run-steps-jump');
  await page.click('#btn-fit');
  await page.locator('#canvas .node').filter({has: page.getByText('Policy Lag', {exact:true})}).click();
  await page.click('[data-feature=params]');
  await page.click('#try-settings');
  await page.getByLabel('Try cbGain', {exact:true}).press('End');
  const output = page.locator('.param-preview output');
  await output.filter({hasText:'Preview: 600 at step 40'}).waitFor();
  await page.click('#dock-preview');
  const plot = page.locator('#try-plot'), table = page.locator('#try-movement');
  const amounts = () => table.locator('td').allTextContents();
  await table.waitFor();
  assert.deepEqual(await table.locator('tbody th').allTextContents(), ['In · QE', 'Out · arrive']);
  assert.deepEqual(await amounts(), ['156','0','195','0']);
  await plot.press('ArrowLeft');
  assert.deepEqual(await amounts(), ['0','0','0','0']);
  await plot.press('Home');
  assert.equal(await table.isVisible(), false);
  await plot.press('PageUp');
  await plot.press('ArrowRight');
  await plot.press('ArrowRight');
  assert.equal(await plot.getAttribute('aria-valuetext'), 'Step 12, Original 800, Preview 800');
  assert.equal(await table.locator('thead th').first().innerText(), 'Moved at 12');
  assert.deepEqual(await amounts(), ['0','0','114','200']);
  assert.deepEqual(await page.locator('#try-due td').allInnerTexts(), ['200\nstep 13','200\nstep 13','0','0']);
  await plot.press('ArrowRight');
  assert.deepEqual(await amounts(), ['150','102','200','200']);
  await page.selectOption('#try-outcome', { label: '1. gdp' });
  await output.filter({hasText:'Preview: 135 at step 40'}).waitFor();
  assert.ok(!await page.isVisible('#try-due'));
  assert.ok(!await table.isVisible(), 'state wires are not transfers');
  assert.equal(await page.innerText('#step-counter'), 'Step 40');
  await page.getByRole('button', { name: 'Discard', exact: true }).click();

  const model = `economy v1
param early = 0
pool Tank @ 140,160 = 10
drain Sink @ 420,160
register Stop @ 260,320 = "early > 1 and step >= 2 ? 1 : 0" goal >= 1
Tank -> Sink : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'tank.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  await page.click('#guard-confirm');
  await page.locator('#canvas .node').filter({hasText:'Tank'}).click();
  await page.click('[data-feature=params]');
  await page.click('#try-settings');
  await page.fill('#try-steps','4');
  await page.getByLabel('Try early', {exact:true}).press('End');
  await output.filter({hasText:'Preview: 8 at step 2'}).waitFor();
  await page.click('#try-paths');
  await table.waitFor();
  assert.deepEqual(await amounts(), ['1','Ended']);
  await plot.press('ArrowLeft');
  await plot.press('ArrowLeft');
  assert.deepEqual(await amounts(), ['1','1']);
  await page.fill('#try-steps','1000');
  await output.filter({hasText:'Original: 0 at step 1000'}).waitFor();
  await plot.waitFor();
  await plot.press('End');
  await plot.press('ArrowLeft');
  assert.deepEqual(await amounts(), ['0','Ended']);
  await page.fill('#try-steps','');
  assert.ok(!await table.isVisible());
};
