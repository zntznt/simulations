'use strict';

module.exports = async function checkOverflow(page, assert) {
  const model = `economy v1
pool Supply @ 100,200 = 4
pool Store @ 400,100 = 2 cap=3
drain Waste @ 400,300
Supply -> Store : available
Supply -> Waste : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'spill.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Supply'}).waitFor();
  const select = i => page.evaluate(i => app.editor._select([...app.diagram.connections.keys()][i], 'conn'), i);
  const mode = page.getByRole('radio', {name:'Overflow', exact:true});
  await select(0); assert.equal(await mode.count(), 0);
  await select(1); await mode.click();
  const status = page.locator('#props-content .sim-meta-row').filter({hasText:'Overflow from'}).locator('b');
  assert.equal(await status.innerText(), 'Store');
  assert.equal(await page.locator('#props-content').getByText('Chance %', {exact:true}).count(), 0);
  await page.click('#btn-undo'); await select(1);
  assert.equal(await mode.getAttribute('aria-checked'), 'false');
  await page.click('#btn-redo'); await select(1);
  assert.equal(await mode.getAttribute('aria-checked'), 'true');
  await page.click('#btn-step');
  const last = name => page.locator('#conn-live .sim-meta-row').filter({hasText:name}).locator('b').innerText();
  assert.equal(await last('Spilled last step'), '3');
  await select(0);
  assert.equal(await last('Moved last step'), '1');
  assert.equal(await last('Spilled to Waste'), '3');
  await page.click('#btn-step');
  assert.equal(await last('Spilled to Waste'), '0');
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await last('Spilled to Waste'), '3');
  await page.evaluate(() => app._exitScrub());
  await page.click('#btn-reset');
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '2');
  await page.fill('#mc-seed', 'spill');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  await page.fill('#run-step', '1');
  await page.locator('#run-step').press('Tab');
  await page.selectOption('#run-wire', {label:'Supply → Store'});
  assert.match(await page.innerText('#run-why-text'), /Sent 1\/4[\s\S]*Spilled 3 → Waste/);
};
