'use strict';

module.exports = async function checkRhythm(page, assert) {
  const model = `economy v1
source Feed @ 100,100
pool Store @ 300,100 = 0
register Pace @ 200,300 = "step < 6 ? 4 : 3"
Feed -> Store : 1 every=4`;
  await page.click('#btn-file-menu');
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await pick.setFiles({name:'rhythm.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Store'}).waitFor();
  await page.evaluate(() => app.editor._select([...app.diagram.connections.keys()][0], 'conn'));
  const panel = page.locator('#props-content');
  const due = panel.locator('.sim-meta-row').filter({hasText:'Due if unchanged'}).locator('b');
  const follow = panel.getByLabel('Follow', {exact:true});
  await follow.fill('Missing');
  assert.equal(await due.innerText(), 'Fallback 4 · step 1');
  await follow.fill('Pace');
  for (let i = 1; i <= 7; i++) {
    await page.click('#btn-step');
    if (i === 5) assert.equal(await due.innerText(), 'Every 4 · step 9');
    if (i === 6) assert.equal(await due.innerText(), 'Every 3 · step 7');
  }
  assert.equal(await due.innerText(), 'Every 3 · step 10');
  assert.equal(await page.locator('#canvas .node').filter({hasText:'Store'}).locator('.n-count').textContent(), '3');
  await page.evaluate(() => app._scrubTo(3));
  assert.equal(await due.innerText(), '—');
  await page.evaluate(() => app._exitScrub());
  await follow.fill('');
  assert.equal(await due.innerText(), 'Every 4 · step 9');
};
