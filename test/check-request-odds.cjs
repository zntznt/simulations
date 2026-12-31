'use strict';

module.exports = async function checkRequestOdds(page, assert) {
  const model = `economy v1
source Tap @ 100,150
pool Tank @ 400,150 = 1 cap=1
Tap -> Tank : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'tap.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Tap'}).waitFor();
  const select = () => page.evaluate(() => app.editor._select([...app.diagram.connections.keys()][0], 'conn'));
  await select();
  const odds = page.locator('#request-odds'), rate = page.locator('#props-content [data-tour="rate"]');
  assert(await odds.isHidden());
  const rng = await page.evaluate(() => app.engine._rng);
  await rate.fill('0.3');
  assert(await odds.isVisible());
  assert.equal(await odds.locator('b').textContent(), '0 at 70% · 1 at 30%');
  assert(await page.evaluate(() => app._hasRandomness()));
  await rate.fill('2.25');
  assert.equal(await odds.locator('b').textContent(), '2 at 75% · 3 at 25%');
  await rate.blur();
  await select();
  assert.equal(await page.evaluate(() => app.engine._rng), rng);
  await page.click('#btn-step');
  assert.equal(await page.evaluate(() => [...app.diagram.nodes.values()][1].resources), 1);
  assert.equal(await odds.locator('b').textContent(), '2 at 75% · 3 at 25%');
  await rate.fill('2');
  assert(await odds.isHidden());
};
