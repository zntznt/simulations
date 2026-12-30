'use strict';

module.exports = async function checkTrialDue(page, assert) {
  await page.emulateMedia({reducedMotion:'reduce'});
  const model = `economy v1
param dispatch = 1
param early = 0
pool Depot @ 140,200 = 5
delay Transit @ 370,200 delay=4
pool Shelf @ 600,200 = 5 cap=5
drain Pickup @ 830,200
delay Mixed @ 370,400 = 2 delay=4
pool Full @ 600,400 = 5 cap=5
source Feed @ 140,400
source Second @ 140,540
register Stop @ 830,400 = "early > 1 and step >= 5 ? 1 : 0" goal >= 1
Depot -> Transit : (step == dispatch ? 5 : 0)
Transit -> Shelf : 5
Shelf -> Pickup : (step == 7 ? 5 : 0)
Feed -> Mixed : (step == 3 ? 2 : 0)
Second -> Mixed : (step == 3 ? 1 : 0)
Mixed -> Full : 5`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'shipment.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  const transit = page.locator('#canvas .node').filter({hasText:'Transit'});
  await transit.waitFor();
  for (let i = 0; i < 3; i++) await page.click('#btn-step');
  await transit.click();
  assert.equal(await page.innerText('.delay-batch-release'), 'due step 5');
  await page.click('[data-feature=params]');
  await page.click('#try-settings');
  await page.getByLabel('Try dispatch', {exact:true}).press('End');
  const output = page.locator('.param-preview output');
  await output.filter({hasText:'Preview: 5 at step 3'}).waitFor();
  await page.click('#dock-preview');
  const plot = page.locator('#try-plot'), due = page.locator('#try-due');
  const check = async (step, expected) => {
    await due.waitFor();
    assert.equal(await plot.getAttribute('aria-valuenow'), String(step));
    assert.deepEqual(await due.locator('td').allInnerTexts(), expected);
  };
  await check(3, ['5\nstep 5', '5\nstep 6', '0', '0']);
  await page.fill('#try-steps','8');
  await output.filter({hasText:'Preview: 0 at step 8'}).waitFor();
  await plot.press('ArrowLeft');
  await check(7, ['—', '—', '0', '0']);
  await plot.press('ArrowLeft');
  await check(6, ['—', '—', '5', '5']);
  await plot.press('ArrowLeft');
  await check(5, ['—', '5\nstep 6', '5', '0']);
  assert.deepEqual(await page.locator('#try-movement td').allTextContents(), ['0','0','0','0']);
  // Follow the shipment through the canvas without trading the trial for
  // the live inspector. Returning to the selected node must work too.
  await page.click('#dock-preview');
  const shelf = page.locator('#canvas .node').filter({hasText:'Shelf'});
  await shelf.click();
  assert.equal(await page.innerText('#try-outcome option:checked'), '3. Shelf');
  await page.locator('#try-movement th').filter({hasText:'In · Transit'}).waitFor();
  assert.equal(await plot.getAttribute('aria-valuenow'), '5');
  await page.waitForFunction(() => document.activeElement.id === 'try-plot');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await plot.getAttribute('aria-valuenow'), '4');
  await page.keyboard.press('ArrowRight');
  await transit.click();
  await check(5, ['—', '5\nstep 6', '5', '0']);
  assert.equal(await page.inputValue('#try-steps'), '8');
  assert.equal(await page.getByLabel('Try dispatch', {exact:true}).getAttribute('aria-valuetext'), '2');
  const mixed = await page.getByRole('option', {name:'5. Mixed', exact:true}).getAttribute('value');
  await page.locator(`[data-trial-node="${mixed}"]`).click();
  assert.equal(await page.innerText('#try-outcome option:checked'), '5. Mixed');
  await output.filter({hasText:'Preview: 5 at step 8'}).waitFor();
  // Two batches due together count once as three units; the held two are separate.
  await check(5, ['3\nstep 7', '3\nstep 7', '2', '2']);
  await plot.press('Home');
  await check(0, ['2\nstep 4', '2\nstep 4', '0', '0']);
  await page.getByLabel('Try early', {exact:true}).press('End');
  await output.filter({hasText:'Preview: 5 at step 5'}).waitFor();
  await plot.press('End');
  await check(8, ['—', 'Ended', '5', 'Ended']);
  await page.fill('#try-steps','');
  assert.ok(!await due.isVisible());
  await page.getByRole('button', {name:'Discard',exact:true}).click();
  assert.equal(await due.count(), 0);
  await page.click('[data-feature=params]');
  assert.equal(await page.innerText('#step-counter'), 'Step 3');
  assert.equal(await page.innerText('.delay-batch-release'), 'due step 5');
};
