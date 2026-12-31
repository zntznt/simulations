'use strict';

module.exports = async function checkThroughput(page, assert) {
  const model = `economy v1
converter Mill @ 100,200 = 6 in=2
pool Output @ 400,200 cap=2
Mill -> Output : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'work.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Mill'}).waitFor();
  const select = () => page.evaluate(() => app.editor._select([...app.diagram.nodes.keys()][0], 'node'));
  await select();
  const cap = page.getByLabel('Batches / step', {exact:true});
  const status = page.locator('#props-content .sim-meta-row').filter({hasText:'Last firing'}).locator('b');
  assert.equal(await cap.inputValue(), '');
  await cap.fill('1'); await cap.press('Tab');
  await page.click('#btn-undo'); await select();
  assert.equal(await cap.inputValue(), '');
  await page.click('#btn-redo'); await select();
  assert.equal(await cap.inputValue(), '1');
  const id = await page.evaluate(() => {
    const [mill, output] = app.diagram.nodes.keys();
    app._knobWatch = output; app._openKnob(mill);
    return mill;
  });
  await page.selectOption('#field-any', id + ' batchLimit');
  await page.fill('#knob-value','2');
  await page.press('#knob-value','Tab');
  await page.waitForFunction(() => app._played() && app._knob.value === 2);
  await page.evaluate(() => app._closeKnob());
  await select();
  assert.equal(await cap.inputValue(), '1');
  for (const [input, output, reason] of [[4,1,'1/1 · Limit reached'], [2,2,'1/1 · Limit reached'], [2,2,'0/1 · Held · Output room 0/1']]) {
    await page.click('#btn-step');
    assert.deepEqual(await page.evaluate(() => [...app.diagram.nodes.values()].map(n => n.resources)), [input,output]);
    assert.equal(await status.textContent(), reason);
  }
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await status.textContent(), '1/1 · Limit reached');
  await page.evaluate(() => app._exitScrub());
  await page.click('#btn-reset');
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '3');
  await page.fill('#mc-seed', 'work');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  await page.selectOption('#run-wire', {label:'Mill → Output'});
  for (const [step, reason] of [[1,'Batch limit 1/step'], [3,'Room 0/1']]) {
    await page.fill('#run-step', String(step));
    await page.locator('#run-step').press('Tab');
    assert.ok((await page.innerText('#run-why-text')).includes(reason));
  }
};
