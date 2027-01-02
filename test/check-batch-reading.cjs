'use strict';

module.exports = async function checkBatchReading(page, assert) {
  const model = 'economy v1\nseed: reach\nsource Roll @ 100,100\npool Score @ 400,100 goal >= 10\nRoll -> Score : 1d6';
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'reach.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Score'}).waitFor();
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '1000');
  await page.fill('#mc-steps', '10');
  await page.fill('#mc-seed', 'reach');
  await page.click('#mc-run');

  const at = n => page.selectOption('#mc-at', String(n));
  const read = () => page.textContent('#mc-band-reading');
  const marker = page.locator('#mc-bands-chart .mc-sample-marker');
  await at(4);
  assert.match(await read(), /Step 4 .*1000\/1000 runs .*mean 11\.15/);
  await page.selectOption('#mc-who', 'here');
  assert.match(await read(), /Step 4 .*395\/1000 runs .*mean 10\.8/);
  assert.match(await page.getAttribute('#mc-bands-chart svg', 'aria-label'), /at step 7/);
  const x = await marker.getAttribute('x1');
  await at(10);
  assert.match(await read(), /Step 10 .*0\/1000 runs .*no readings/);
  assert.ok(Number(await marker.getAttribute('x1')) > Number(x));
  assert.match(await page.innerText('#mc-replay-scope'), /1000 ended before step 10/);
  await at('');
  assert.equal(await marker.count(), 0);
  assert.match(await read(), /By step/);

  // A read-only pass, then one explicit mark. The highest scores at step 2 have
  // all ended: step 3 has zero readings for them but they can still be replayed.
  await at(2);
  await page.click('#mc-reading summary');
  const cursor = page.locator('#mc-bin-range'), mark = page.locator('#mc-bin-mark');
  const before = await page.innerText('#mc-selection');
  const last = page.locator('#mc-outcomes button.mc-bar').last();
  const bin = Number(await last.getAttribute('data-bin'));
  await page.locator('#mc-profile span').nth(bin).click();
  const expected = (await last.getAttribute('title')).replace(/^Score:/, 'Value:');
  assert.equal(await page.innerText('#mc-bin-value'), expected);
  assert.equal(await page.innerText('#mc-selection'), before);
  await cursor.press('Home');
  const first = await page.innerText('#mc-bin-value');
  await cursor.press('End');
  const high = await page.innerText('#mc-bin-value');
  assert.notEqual(high, first);
  assert.equal(high, expected);
  assert.equal(await page.innerText('#mc-selection'), before);
  await mark.press('Enter');
  assert.ok(await mark.evaluate(b => b === document.activeElement));
  const picked = await page.innerText('#mc-selection');
  assert.match(picked, /^Selected [1-9]/);
  await at(3);
  assert.match(await read(), /Step 3 .*0\/\d+ selected .*no readings/);
  assert.match(await page.innerText('#mc-stats-scope'), /Statistics: 0 of [1-9]/);
  await page.click('#mc-open-run');
  await page.waitForFunction(() => app._runView.ready);
  assert.match(await page.innerText('#run-source-note'), /Ended at 2 .*before batch step 3/);
  await page.click('#run-close');
  assert.equal(await page.inputValue('#mc-at'), '3');
  await at(2);
  assert.equal(await page.innerText('#mc-selection'), picked);
  await page.locator('#mc-outcomes button.mc-bar').last().click();
  assert.equal(await page.innerText('#mc-selection'), before);
};
