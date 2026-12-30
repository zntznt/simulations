'use strict';

module.exports = async function checkOtherOutcomes(page, assert) {
  const model = `economy v1
param reverse = 0
param extra = 0
register Water @ 150,180 = "step % 2"
register Alarm @ 340,180 = "reverse == 1 ? 1 - Water : Water"
register Pump @ 530,180 = "reverse == 1 ? 1 - Alarm : Alarm"
register Spare @ 340,340 = "extra + reverse * Water"
register Stop @ 150,340 = "extra > 1 and step >= 2 ? 1 : 0" goal >= 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'signals.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  const pump = page.locator('#canvas .node').filter({ hasText: 'Pump' });
  await pump.waitFor();
  for (let i = 0; i < 4; i++) await page.click('#btn-step');
  await pump.click();
  const snapshot = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),app._undoStack]));
  const before = await snapshot();
  await page.click('#dock-preview');
  const output = page.locator('.param-preview output');
  const cue = page.locator('.param-preview summary');
  const turn = async (key, amount) => {
    const slider = page.getByLabel('Try ' + key, {exact:true});
    for (let i = 0; i < Math.abs(amount); i++) await slider.press(amount > 0 ? 'ArrowRight' : 'ArrowLeft');
    await output.filter({ hasText:'Preview:' }).waitFor();
  };
  await output.filter({ hasText:'Preview:' }).waitFor();
  assert.ok(!await cue.isVisible());
  await turn('reverse',10);
  assert.ok(await cue.isVisible(), 'matching Pump should invite inspection of Alarm');
  assert.match(await cue.innerText(), /Alarm differs at step 4/);
  await cue.press('Enter');
  const list = page.locator('.param-preview details ul');
  assert.match(await list.innerText(), /Alarm.*0 → 1/);
  assert.equal(await page.innerText('#try-outcome option:checked'), '3. Pump');
  assert.equal(await page.inputValue('#try-steps'), '4');
  assert.match(await output.innerText(), /Original: 0 at step 4\nPreview: 0 at step 4/);
  await cue.press('Space');
  assert.ok(!await list.isVisible());
  await turn('extra',10);
  assert.match(await cue.innerText(), /2 other outcomes differ/);
  await cue.click();
  assert.equal(await list.locator('li').count(), 2);
  await page.getByLabel('Role of extra').selectOption({ label: 'Assumption' });
  await output.filter({ hasText:'Controls only:' }).waitFor();
  assert.match(await cue.innerText(), /2 other outcomes differ/);
  await turn('extra',1);
  assert.match(await output.innerText(), /Preview: 0 at step 2/);
  assert.ok(!await cue.isVisible(), 'different end steps');
  await page.click('#dock-preview');
  const plot = page.locator('#try-plot');
  assert.match(await plot.getAttribute('aria-valuetext'), /Step 4, Original 0, Preview ended at 2/);
  await page.click('#dock-preview');
  const badges = page.locator('.field-trial-values text');
  assert.equal(await badges.count(), 0, 'never continue an ended trial');
  assert.match(await page.innerText('#try-canvas'), /ended.*2/);
  await turn('extra',-11);
  const samples = await badges.allTextContents();
  assert.equal(samples[1], 'T 1', 'Alarm');
  assert.equal(samples[2], 'T 0', 'Pump');
  assert.ok(await cue.isVisible());
  await page.selectOption('#try-outcome',{label:'4. Spare'});
  await page.fill('#try-steps','1000');
  await output.filter({ hasText:'Preview: 0 at step 1000' }).waitFor();
  await plot.waitFor();
  await plot.press('End');
  await plot.press('ArrowLeft');
  assert.equal(await plot.getAttribute('aria-valuetext'), 'Step 999, Original 0, Preview 1');
  assert.equal((await badges.allTextContents())[3], 'T 1');
  await page.click('#try-paths');
  assert.equal(await badges.count(), 0);
  await page.click('#try-paths');
  await page.click('#dock-preview');
  await page.fill('#try-steps','4');
  await page.selectOption('#try-outcome',{label:'2. Alarm'});
  await output.filter({ hasText:'Preview: 1 at step 4' }).waitFor();
  assert.ok(!await cue.isVisible(), 'the watched value differs');
  await page.selectOption('#try-outcome',{label:'3. Pump'});
  await cue.waitFor();
  await page.fill('#try-steps','');
  assert.ok(!await plot.isVisible());
  assert.equal(await badges.count(), 0);
  assert.ok(!await cue.isVisible(), 'invalid edit clears the previous comparison');
  await page.getByRole('button',{name:'Discard',exact:true}).click();
  assert.equal(await snapshot(),before);
};
