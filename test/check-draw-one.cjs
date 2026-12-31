'use strict';

module.exports = async function checkDrawOne(page, assert) {
  const model = `economy v1
seed: draw0
type Red = #ff0000
type Blue = #0000ff
pool Bag @ 100,150 resources=3 colorMap={"#ff0000":2,"#0000ff":1}
pool Hand @ 400,150
Bag -> Hand : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'bag.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Bag'}).waitFor();
  const select = () => page.evaluate(() => app.editor._select([...app.diagram.connections.keys()][0], 'conn'));
  await select();
  const mode = page.getByRole('radio', {name:'Draw one', exact:true});
  await mode.click();
  await page.click('#btn-undo'); await select();
  assert.equal(await mode.getAttribute('aria-checked'), 'false');
  await page.click('#btn-redo'); await select();
  assert.equal(await mode.getAttribute('aria-checked'), 'true');
  const stock = page.locator('#draw-stock');
  assert.deepEqual(await stock.locator('.type-count').allTextContents(), ['1/3','2/3']);
  const before = await page.evaluate(() => app.engine._rng);
  await select(); await select();
  assert.equal(await page.evaluate(() => app.engine._rng), before);
  const draw = () => stock.locator('.type-row').first().textContent();
  const trace = [];
  for (const left of [2,1,0]) {
    await page.click('#btn-step');
    assert.equal(await stock.locator('.props-info').textContent(), 'Eligible now · ' + left);
    trace.push(await draw());
    assert.equal(await page.locator('#canvas .node').filter({hasText:'Hand'}).locator('.n-count').textContent(), String(3-left));
  }
  assert.equal(trace.filter(t => t.startsWith('Drew Red')).length, 2);
  assert.equal(trace.filter(t => t.startsWith('Drew Blue')).length, 1);
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await draw(), trace[0]);
  assert.equal(await stock.locator('.type-row').count(), 1);
  await page.evaluate(() => app._exitScrub());
  await page.click('#btn-reset');
  await page.click('#btn-step');
  assert.equal(await draw(), trace[0]);
  await page.click('#btn-reset');
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '3');
  await page.fill('#mc-seed', 'draw');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  await page.selectOption('#run-wire', {label:'Bag → Hand'});
  await page.fill('#run-step','1');
  await page.locator('#run-step').press('Tab');
  assert.match(await page.innerText('#run-why-text'), /Drew (Red · 2|Blue · 1)\/3 before draw/);
};
