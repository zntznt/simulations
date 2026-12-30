'use strict';

module.exports = async function checkTrialSteps(page, assert) {
  const model = `economy v1
param enabled = 0
param count = 7
param rate = 0.25
param offset = -3
register Reading @ 320,220 = "enabled == 1 ? count : 0"`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'steps.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Reading'}).click();
  await page.click('#dock-preview');
  const slider = key => page.getByLabel('Try ' + key, {exact:true});
  const mode = (key, name) => page.getByRole('button', {name:key + ': ' + name, exact:true});
  const value = key => slider(key).getAttribute('aria-valuetext');
  const output = page.locator('.param-preview output');
  const read = n => output.filter({hasText:'Preview: ' + n + ' at step'}).waitFor();
  const snap = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),app._undoStack]));
  const before = await snap();
  await read(0);
  await mode('enabled','0 or 1').click();
  assert.equal(await value('enabled'), '0');
  assert.ok(await page.getByRole('button',{name:'Apply to model',exact:true}).isDisabled());
  await slider('enabled').press('ArrowRight');
  await read(7);
  await slider('enabled').press('ArrowRight');
  assert.equal(await value('enabled'), '1');
  await mode('count','Whole steps').press('Enter');
  await slider('count').press('ArrowRight');
  await read(8);
  await mode('count','Fine steps').click();
  assert.equal(await value('count'), '8');
  await slider('count').press('ArrowLeft');
  assert.equal(await value('count'), '7.98');
  assert.ok(await mode('count','Whole steps').isDisabled());
  await slider('count').press('ArrowRight');
  await mode('count','Whole steps').click();
  await slider('count').press('ArrowLeft');
  await read(7);
  const toggle = slider('enabled');
  await toggle.scrollIntoViewIfNeeded();
  const box = await toggle.boundingBox();
  assert.ok(box.width > 180, "use the panel width for fine movement");
  await page.mouse.click(box.x + 4, box.y + box.height/2);
  await read(0);
  assert.equal(await value('enabled'), '0');
  await mode('enabled','Fine steps').click();
  await toggle.press('ArrowRight');
  assert.equal(await value('enabled'), '0.1');
  await slider('rate').press('ArrowRight');
  assert.equal(await value('rate'), '0.2525');
  await mode('offset','Whole steps').click();
  await slider('offset').press('ArrowLeft');
  assert.equal(await value('offset'), '-4');
  await page.getByRole('button',{name:'Discard',exact:true}).click();
  assert.equal(await snap(),before);
};
