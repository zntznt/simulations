'use strict';

module.exports = async function checkReplayProfiles(page, assert) {
  // No numeric parameters: the profile action must not depend on Try a change.
  const rule = every => ({ nodeId: 'n1', mode: 'interval', every });
  const profiles = [{ name: 'Fast', rules: [rule(1)] }, { name: 'Manual', rules: [] }];
  const model = `economy v1
player enabled rules=${JSON.stringify([rule(2)])} profiles=${JSON.stringify(profiles)} active=1
source Load @ 120,160 interactive
pool Store @ 380,160 = 0 goal >= 2
Load -> Store : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'profiles.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  await page.locator('#canvas .node').filter({ hasText: 'Load' }).waitFor();
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs','2');
  await page.fill('#mc-steps','6');
  await page.fill('#mc-seed','shift');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  const state = () => page.evaluate(() => {
    const v = app._runView;
    return JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack,
      v.base, v.res, v.run.engine.captureState(), v.wire, v.at]);
  });
  const before = await state();
  const open = page.locator('#run-profiles'), scan = page.locator('#profile-step');
  await open.click();
  await scan.waitFor();
  assert.ok(await page.isHidden('#profile-draws'));
  assert.equal(await scan.getAttribute('max'), '2');
  assert.match(await page.innerText('#profile-status'), /Mover: Load .*last steps 2 \/ 3/);
  assert.match(await page.innerText('#profile-sides'), /Original · Fast[\s\S]*Trial · Default/);
  const first = page.locator('#profile-first');
  assert.deepEqual(await first.locator('button').allTextContents(), ['Attempt · step 2', 'Firing · step 2', 'Amount · step 2']);
  const all = page.locator('#profile-all'), counts = page.locator('#profile-counts');
  await scan.press('Home');
  await all.click();
  await counts.getByText(/Amount 2\/2/).click();
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '2');
  assert.match(await counts.innerText(), /2 with unequal lengths/);
  assert.equal(await all.innerText(), 'Hide counts');
  await page.click('#profile-resume');
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '1');
  await first.getByText('Amount · step 2').click();
  assert.equal(await scan.inputValue(), '2');
  const lines = page.locator('#profile-sides strong');
  assert.match(await lines.first().innerText(), /attempted · Fired · Moved 1/);
  assert.match(await lines.last().innerText(), /waited · Did not fire · Moved 0/);
  await page.locator('#profile-choices').evaluate(el => {
    el.children[1].click(); el.children[0].click(); el.children[1].click();
  });
  await scan.waitFor();
  assert.ok(await counts.isHidden());
  await all.click();
  await counts.getByText('Attempt unavailable').waitFor();
  assert.doesNotMatch(await first.innerText(), /Attempt/);
  assert.match(await lines.last().innerText(), /No rule · Did not fire · Moved 0/);
  assert.equal(await scan.inputValue(), '2');
  assert.match(await page.innerText('#profile-status'), /last steps 2 \/ 6/);
  await page.click('#profile-return');
  assert.equal(await state(), before);
  assert.ok(await open.evaluate(el => document.activeElement === el));
  await open.click();
  await page.click('#run-close');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  assert.ok(await scan.isHidden());
  assert.ok(await open.isVisible());
  await page.click('#run-close');

  // Equal draw counts need not mean the selected mover got the same draw.
  const goal = nodeId => ({ nodeId, mode: 'goal', goalId: 'n5', target: 10, chance: 40 });
  const a = goal('n1'), b = goal('n3');
  const submit = { nodeId: 'n10', mode: 'condition', condVar: 'Due', condOp: '==', condValue: 1 };
  const reserve = { ...rule(1), nodeId: 'n11' };
  const alternatives = [{ name: 'Swap', rules: [b, a] }, { name: 'Solo', rules: [a] },
    { name: 'Duplicate', rules: [a, a] }, { name: 'Same', rules: [a, b] },
    { name: 'Blocked', rules: [a, b, { ...submit, condValue: 2 }, reserve] },
    { name: 'Available', rules: [a, b, submit] },
    { name: 'Dispatch', rules: [a, b, { ...rule(1), nodeId: 'n6' }] }];
  const stochastic = `economy v1
player enabled rules=${JSON.stringify([a,b,submit,reserve])} profiles=${JSON.stringify(alternatives)}
source Fill @ 120,160 interactive
drain Out @ 380,160
source Load @ 120,360 interactive
drain Exit @ 380,360
pool Target @ 640,160 = 0
source Send @ 120,520 interactive
delay Queue @ 380,520 delay=2 cap=5
drain Done @ 640,520
source Idle @ 120,680 interactive
source Submit @ 680,520 interactive
source Reserve @ 680,680 interactive
pool Slot @ 920,520 = 0 cap=1
register Due @ 920,680 = "step"
Submit -> Slot : 1
Reserve -> Slot : 1
Send -> Queue : 1
Idle -> Queue : 1
Queue -> Done : 1
Fill -> Out : 1
Load -> Exit : 1`;
  await page.click('#btn-file-menu');
  const [file] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await file.setFiles({ name: 'draw.econ', mimeType: 'text/plain', buffer: Buffer.from(stochastic) });
  await page.click('#guard-confirm');
  await page.locator('#canvas .node').filter({ hasText: 'Fill' }).waitFor();
  if (await page.isHidden('#mc-runs')) await page.click('[data-tab=batch]');
  await page.fill('#mc-runs','2');
  await page.fill('#mc-steps','4');
  await page.fill('#mc-seed','draw');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  await page.selectOption('#run-wire', { label: 'Fill → Out' });
  await open.click();
  await scan.waitFor();
  const markers = page.locator('#profile-draws button');
  assert.deepEqual(await markers.allTextContents(), ['Rule draw position first differs at step 1']);
  await page.click('#profile-choices button:text-is("Solo")');
  await scan.waitFor();
  assert.equal(await markers.count(), 2);
  await all.click();
  await page.getByText(/with observed draw shifts/).waitFor();
  await markers.first().click();
  assert.equal(await scan.inputValue(), '2');
  await markers.last().click();
  assert.equal(await scan.inputValue(), '1');
  for (const name of ['Duplicate', 'Same']) {
    await page.locator('#profile-choices').getByRole('button', {name, exact:true}).click();
    await scan.waitFor();
    assert.ok(await page.isHidden('#profile-draws'));
    if (name === 'Same') assert.deepEqual(await first.locator('span').allTextContents(),
      ['Attempt · same', 'Firing · same', 'Amount · same']);
  }
  await page.selectOption('#run-wire', { label: 'Submit → Slot' });
  for (const [name, label] of [['Blocked', 'Different attempts · same amount'], ['Available', 'Same attempts · different amount']]) {
    await page.locator('#profile-choices').getByRole('button', {name, exact:true}).click();
    await scan.waitFor();
    await all.click();
    await counts.getByText(label + ' 2/2 · run 1', {exact:true}).click();
    await scan.waitFor();
    assert.equal(await scan.inputValue(), '2');
    await page.click('#profile-resume');
    await scan.waitFor();
  }
  await page.selectOption('#run-wire', { label: 'Queue → Done' });
  await scan.waitFor();
  const inputs = page.locator('#profile-inputs button');
  assert.equal(await inputs.count(), 0);
  await page.locator('#profile-choices').getByRole('button', {name:'Dispatch'}).click();
  await scan.waitFor();
  await scan.press('End');
  assert.deepEqual(await inputs.allTextContents(), ['Send → Queue · step 1']);
  await inputs.click();
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '1');
  assert.equal(await page.innerText('#run-wire option:checked'), 'Send → Queue');
  assert.equal(await inputs.innerText(), 'Back to Queue → Done · step 4');
  await inputs.click();
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '4');
  await page.click('#profile-return');
  assert.equal(await page.innerText('#run-wire option:checked'), 'Fill → Out');
  await page.click('#run-close');
};
