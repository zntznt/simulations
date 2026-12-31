'use strict';

module.exports = async function checkAvailable(page, assert) {
  const model = `economy v1
type Red = #ff0000
type Blue = #0000ff
source Paint @ 100,150 color=Red
pool Supply @ 320,150 = 3 of Blue
pool Store @ 540,150 pull=all
Paint -> Supply : (step == 1 ? 2 : 0)
Supply -> Store : 1 color=Red`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'available.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Supply'}).waitFor();
  const select = i => page.evaluate(i => app.editor._select([...app.diagram.connections.keys()][i], 'conn'), i);
  const available = page.getByRole('radio', {name:'Available', exact:true});
  const eligible = page.locator('#props-content .sim-meta-row').filter({hasText:'Eligible now'}).locator('b');
  await select(0);
  assert.equal(await available.count(), 0);
  await select(1);
  await available.click();
  assert.equal(await eligible.innerText(), '0 of 3');
  await page.click('#btn-undo');
  await select(1);
  assert.equal(await available.getAttribute('aria-checked'), 'false');
  await page.click('#btn-redo');
  await select(1);
  assert.equal(await available.getAttribute('aria-checked'), 'true');
  await page.click('#btn-step');
  assert.equal(await eligible.innerText(), '2 of 5');
  await page.click('#btn-step');
  assert.equal(await eligible.innerText(), '0 of 3');
  assert.equal(await page.locator('#canvas .node').filter({hasText:'Store'}).locator('.n-count').textContent(), '2');
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await eligible.innerText(), '—');
  await page.evaluate(() => app._exitScrub());
  await page.click('#btn-reset');
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '2');
  await page.fill('#mc-seed', 'available');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  await page.selectOption('#run-wire', {label:'Supply → Store'});
  for (const [step, text] of [[1,'No Red'], [2,'Sent 2/2']]) {
    await page.fill('#run-step', String(step));
    await page.locator('#run-step').press('Tab');
    assert.ok((await page.innerText('#run-why-text')).includes(text));
  }
};
