'use strict';

module.exports = async function checkReplayChange(page, assert) {
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles(require.resolve('../docs/restock.econ'));
  await page.locator('#canvas .node').filter({ hasText: 'Restock' }).waitFor();
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '200');
  await page.fill('#mc-steps', '50');
  await page.fill('#mc-seed', 'stock');
  await page.click('#mc-run');
  await page.locator('#mc-outcomes tbody tr').filter({ hasText: 'Sales' }).locator('button').first().click();
  await page.selectOption('#mc-at', '11');
  const selection = await page.innerText('#mc-selection');
  const open = async () => {
    await page.click('#mc-open-run');
    await page.waitForFunction(() => app._runView.ready);
    assert.equal(await page.inputValue('#run-no'), '110');
    assert.equal(await page.inputValue('#run-step'), '11');
  };
  await open();

  // The missed attempt empties the shelf. The next delivery lands too late for that step's demand.
  const why = async label => {
    await page.selectOption('#run-wire', { label });
    return page.innerText('#run-why-text');
  };
  const shelfAt = async (step, count) => assert.match(await page.getAttribute('#run-canvas', 'aria-label'),
    new RegExp(`^Run 110, step ${step}\\..*\\bShelf ${count}\\b`));
  const missed = await why('Restock → Shelf');
  assert.match(missed, /Player waits[\s\S]*chance missed[\s\S]*Shelf = 2 before transfers/);
  assert.match(await why('Shelf → Sales'), /Sent 2\/2/);
  await shelfAt(11, 0);
  await page.click('#run-forward');
  const unmet = await why('Shelf → Sales');
  assert.match(unmet, /Stock 0/);
  assert.doesNotMatch(unmet, /Sent/);
  assert.match(await why('Restock → Shelf'), /Sent 5\/5[\s\S]*Player attempted: Shelf = 0 before transfers/);
  await shelfAt(12, 5);
  await page.click('#run-back');
  assert.equal(await page.inputValue('#run-step'), '11');
  assert.equal(await page.innerText('#run-why-text'), missed);

  await page.selectOption('#run-wire', { index: 1 });
  const state = () => page.evaluate(() => {
    const v = app._runView;
    return JSON.stringify([app.engine.captureState(), app._undoStack, v.run.engine.captureState(), v.wire, v.at, v.renderer._scale, v.renderer._panX, v.renderer._panY]);
  });
  const original = await state();
  const value = page.getByLabel('Trial delivery', { exact: true });
  const row = name => page.locator('#run-readings > div').filter({ hasText: name });
  const read = name => row(name).locator('span').innerText();
  await page.click('#run-try');
  await value.fill('6');
  await page.waitForSelector('#run-result:visible');
  assert.equal(await read('Sales'), '93 → 95');
  await page.getByRole('button', { name: 'Which starts change Sales?', exact: true }).click();
  const map = page.locator('#run-map');
  await map.getByRole('button', { name: 'Start 12, first difference at step 27', exact: true }).click();
  await page.waitForSelector('#run-result:visible');
  assert.equal(await page.inputValue('#run-scan'), '27');
  assert.match(await map.locator('strong').innerText(), /Step 27/);
  await map.getByRole('button', { name: 'Later starts' }).click();
  await map.locator('[data-step="14"]').waitFor();
  await map.getByRole('button', { name: 'Close start map' }).click();
  assert.ok(await map.isHidden());
  await row('Restock').getByText('Split 13').click();
  assert.equal(await read('Restock'), '5 → 6');
  const evidence = page.locator('#run-evidence span');
  assert.match(await evidence.first().innerText(), /Sent 5\/5/);
  assert.match(await evidence.last().innerText(), /Sent 6\/6/);
  await page.locator('#run-scan').press('ArrowLeft');
  assert.equal(await read('Restock'), '5 → 5');
  await row('Sales').getByText('Split 27').click();
  assert.equal(await page.inputValue('#run-scan'), '27');
  await row('Shelf').filter({ hasNotText: 'Restock' }).getByText('Return 36').click();
  assert.equal(await read('EmptySteps'), '3 → 2');
  assert.equal(await row('Shelf').filter({ hasNotText: 'Restock' }).locator('span').innerText(), '0 → 0');
  await page.selectOption('#run-wire', { index: 2 });
  assert.ok(await row('Shelf → Sales').isVisible());
  await evidence.last().waitFor();
  assert.doesNotMatch(await evidence.last().innerText(), /Player attempted/);
  assert.equal(await page.inputValue('#run-scan'), '36');
  const start = page.locator('#run-start');
  assert.equal(await start.inputValue(), '12');
  await start.press('ArrowLeft');
  await page.waitForSelector('#run-result:visible');
  assert.equal(await value.inputValue(), '6');
  assert.equal(await page.inputValue('#run-scan'), '36');
  assert.equal(await page.getAttribute('#run-scan', 'min'), '11');
  assert.ok(await row('Shelf → Sales').isVisible());
  await start.press('Home');
  await start.press('End');
  await page.waitForSelector('#run-result:visible');
  assert.equal(await page.inputValue('#run-scan'), '50');
  assert.equal(await page.getAttribute('#run-scan', 'min'), '50');
  assert.equal(await page.inputValue('#run-step'), '11');
  await value.fill('5');
  assert.ok(await page.locator('#run-result').isHidden());
  await page.click('#run-return');
  assert.equal(await state(), original);

  // The canvas and its wire line keep their own step while the comparison moves.
  const wireText = () => page.innerText('#run-why-text');
  const plain = await wireText();
  assert.equal(plain, missed);
  const trial = async () => {
    await page.click('#run-try');
    await value.fill('6');
    await page.waitForSelector('#run-result:visible');
  };
  const returned = async () => {
    assert.ok(await page.locator('#run-change').isHidden());
    assert.ok(await page.locator('#run-overlay').isVisible());
    assert.equal(await page.evaluate(() => document.activeElement.id), 'run-try');
    assert.equal(await page.textContent('#run-anchor'), '');
    assert.equal(await wireText(), plain);
    assert.equal(await state(), original);
  };
  await trial();
  await row('Restock').getByText('Split 13').click();
  assert.equal(await page.innerText('#run-at'), '13');
  assert.match(await page.innerText('#run-anchor'), /Original.*Canvas at step 11$/);
  assert.match(await wireText(), /^Original canvas · step 11: Player waits/);
  assert.match(await evidence.last().innerText(), /Sent 6\/6/);

  // Something inside the trial may use Escape first. The next one goes back.
  await page.evaluate(() => document.getElementById('run-scan')
    .addEventListener('keydown', e => e.preventDefault(), { once: true }));
  await page.locator('#run-scan').press('Escape');
  assert.ok(await page.locator('#run-change').isVisible());
  await page.locator('#run-scan').press('Escape');
  await returned();

  // The same with focus on the page itself, as after a click on plain text.
  await trial();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape');
  await returned();
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#run-overlay').isHidden());
  assert.equal(await page.innerText('#mc-selection'), selection);
  await open();

  await page.click('#run-try');
  await value.fill('6');
  await page.click('#run-close');
  assert.equal(await page.innerText('#mc-selection'), selection);
  await open();
  assert.ok(await page.locator('#run-change').isHidden());
  await page.locator('#run-range').press('End');
  await page.waitForFunction(() => document.getElementById('run-try').disabled);
  await page.click('#run-back');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#run-try');
  await value.fill('6');
  await page.waitForSelector('#run-result:visible');
  assert.equal(await page.inputValue('#run-scan'), '50');
  assert.ok(await page.locator('#run-change').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('#run-return');

  // A broken restore must not silently compare against a different future.
  await page.click('#run-try');
  await page.evaluate(() => {
    const run = app._runView.run, capture = run.engine.captureState.bind(run.engine);
    run.engine.captureState = () => ({ ...capture(), rng: 42 });
  });
  await value.fill('6');
  await page.waitForFunction(() => document.getElementById('run-progress').textContent.includes('did not match'));
  assert.ok(await page.locator('#run-result').isHidden());
};
