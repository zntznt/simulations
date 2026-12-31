'use strict';

module.exports = async function checkBatches(page, assert) {
  const model = `economy v1
converter Mill @ 100,200 = 8 in=4
pool Left @ 400,100
pool Right @ 400,300 cap=3
Mill -> Left : 2
Mill -> Right : 2`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'mill.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Mill'}).waitFor();
  const select = () => page.evaluate(() => app.editor._select([...app.diagram.nodes.keys()][0], 'node'));
  const mode = name => page.getByRole('radio', {name, exact:true});
  const reading = page.locator('#props-content .sim-meta-row').filter({hasText:'Last firing'}).locator('b');
  await select();
  assert.equal(await mode('Allow partial').getAttribute('aria-checked'), 'true');
  await mode('Complete batch').click();
  await page.click('#btn-undo');
  await select();
  assert.equal(await mode('Allow partial').getAttribute('aria-checked'), 'true');
  await page.click('#btn-redo');
  await select();
  assert.equal(await mode('Complete batch').getAttribute('aria-checked'), 'true');
  await page.click('#btn-step');
  assert.equal(await reading.textContent(), '1 batch · Held · Right room 1/2');
  assert.deepEqual(await page.evaluate(() => [...app.diagram.nodes.values()].map(n => n.resources)), [4,2,2]);
  await page.click('#btn-step');
  assert.equal(await reading.textContent(), 'Held · Right room 1/2');
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await reading.textContent(), '1 batch · Held · Right room 1/2');
  await page.evaluate(() => app._exitScrub());
  await page.click('#btn-reset');
  assert.equal(await reading.textContent(), '—');
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '2');
  await page.fill('#mc-seed', 'mill');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  await page.fill('#run-step', '1');
  await page.locator('#run-step').press('Tab');
  for (const label of ['Mill → Left', 'Mill → Right']) {
    await page.selectOption('#run-wire', {label});
    assert.match(await page.innerText('#run-why-text'), /Sent 2\/4[\s\S]*Batch held[\s\S]*Right · room 1\/2/);
  }
};
