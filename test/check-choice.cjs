'use strict';

module.exports = async function checkChoice(page, assert) {
  const model = `economy v1
source Button @ 100,150
source A @ 300,100 passive
source B @ 300,220 passive
pool Left @ 500,100
pool Right @ 500,220
Button ~> A trigger
Button ~> B trigger weight=3
A -> Left : 1
B -> Right : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'button.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Button'}).waitFor();
  const select = () => page.evaluate(() => app.editor._select([...app.diagram.connections.keys()][0], 'conn'));
  await select();
  const mode = page.getByRole('radio', {name:'Choose one', exact:true});
  await mode.click();
  await page.click('#btn-undo'); await select();
  assert.equal(await mode.getAttribute('aria-checked'), 'false');
  await page.click('#btn-redo'); await select();
  assert.equal(await mode.getAttribute('aria-checked'), 'true');
  const panel = page.locator('#props-content');
  const read = name => panel.locator('.sim-meta-row').filter({hasText:name}).locator('b').textContent();
  assert.equal(await read('This share'), '1/4');
  await panel.getByLabel('Weight', {exact:true}).fill('0');
  assert.equal(await read('This share'), 'Off');
  await page.click('#btn-step');
  assert.equal(await read('Selected'), 'B · 3/3');
  assert.equal(await read('Result'), 'Fired');
  await page.click('#btn-reset');
  assert.equal(await read('Selected'), '—');
  await page.evaluate(() => { [...app.diagram.nodes.values()][0].activation = 'interactive'; });
  await page.click('#btn-run');
  await page.locator('#canvas .node').filter({hasText:'Button'}).click();
  assert.match(await page.innerText('#action-receipt'), /B · 3\/3 · Fired/);
  await page.click('#btn-run');
};
