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
    const $ = id => document.getElementById(id);
    return JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack,
      v.base, v.res, v.run.engine.captureState(), v.wire, v.at,
      v.runs, v.run.index, v.renderer.selectedId, app._mcView(), $('run-picked').textContent,
      ['run-no', 'run-step', 'run-range', 'run-wire'].map(id => $(id).value),
      ['run-no', 'run-prev', 'run-next', 'run-try'].map(id => $(id).disabled),
      ['run-controls', 'run-try', 'run-profiles', 'run-why-text'].map(id => $(id).hidden)]);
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
  // Nothing is selected here, so nothing may be called outside a selection.
  assert.equal(await counts.locator('b').innerText(), 'Whole batch: all 2 runs');
  assert.match(await counts.innerText(), /Pairs differing on shared steps/);
  const identity = page.locator('#profile-status b'), resume = page.locator('#profile-resume');
  assert.equal(await identity.innerText(), 'Example run 1');
  assert.equal(await resume.innerText(), 'Back to comparison · run 1 · step 1');
  assert.equal(await all.innerText(), 'Hide counts');
  await resume.click();
  await scan.waitFor();
  assert.equal(await identity.innerText(), 'Run 1');
  assert.ok(await resume.isHidden());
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
    await counts.getByText(label + ' 2/2 · example run 1', {exact:true}).click();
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

  // A strict cohort only orders the replay. The scan covers the whole batch, so
  // its example may be a run outside the cohort, and must still lead back.
  // Score alone is random. The original ends at step 5, every-step Stop at 3.
  const send = condValue => ({ nodeId: 'n1', mode: 'condition', condVar: 'Due', condOp: '==', condValue });
  const hold = { ...rule(1), nodeId: 'n2' }, stop = every => ({ ...rule(every), nodeId: 'n5' });
  const source = [send(1), hold, stop(2)];
  const trials = [{ name: 'Blocked', rules: [send(2), hold, stop(1)] },
    { name: 'Available', rules: [send(1), stop(1)] },
    { name: 'Same', rules: source }, { name: 'Shorter', rules: [send(1), hold, stop(1)] }];
  const cohortModel = `economy v1
param spare = 1
player enabled rules=${JSON.stringify(source)} profiles=${JSON.stringify(trials)}
source Submit @ 120,160 interactive
source Reserve @ 120,320 interactive
pool Slot @ 380,160 = 0 cap=1
register Due @ 640,160 = "step"
source Stop @ 120,480 interactive
pool Finish @ 380,480 = 0 goal >= 3
source Luck @ 120,640
pool Score @ 380,640 = 0
Submit -> Slot : 1
Reserve -> Slot : 1
Stop -> Finish : 1
Luck -> Score : 1 chance=50`;
  await page.click('#btn-file-menu');
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await picker.setFiles({ name: 'cohort.econ', mimeType: 'text/plain', buffer: Buffer.from(cohortModel) });
  await page.click('#guard-confirm');
  await page.locator('#canvas .node').filter({ hasText: 'Score' }).waitFor();
  if (await page.isHidden('#mc-runs')) await page.click('[data-tab=batch]');
  const total = 24;
  await page.fill('#mc-runs', String(total));
  await page.fill('#mc-steps', '6');
  await page.fill('#mc-seed', 'cohort');
  await page.click('#mc-run');
  await page.waitForFunction(n => !app._mcBusy && app._mcLast?.runs === n, total);
  // Most common Score other than run 1's. Every pair splits, so run 1 is the example.
  const scores = await page.evaluate(() => app._mcLast.nodes.find(n => n.label === 'Score').samples);
  const values = [...new Set(scores)].sort((x, y) => x - y);
  const size = value => scores.filter(x => x === value).length;
  const chosen = values.filter(x => x !== scores[0]).sort((x, y) => size(y) - size(x))[0];
  const cohort = scores.flatMap((x, i) => x === chosen ? [i] : []);
  assert.ok(cohort.length > 1 && cohort.length < total, 'fixture needs a strict cohort of several runs');
  await page.locator('#mc-outcomes tbody tr').filter({ hasText: 'Score' })
    .locator('button[data-bin]').nth(values.indexOf(chosen)).click();
  const selection = () => page.evaluate(() => JSON.stringify(app._mcView()));
  const selected = await selection();
  // A live run already under way: a leak into it would not look like a reset.
  await page.evaluate(() => { app.engine.doStep(); });
  await page.click('#mc-open-run');
  const matched = page.getByText('Matches the batch', { exact: true });
  await matched.waitFor();
  assert.deepEqual(await page.evaluate(() => app._runView.runs), cohort);
  // Neither the first run of the cohort nor the last step: both must come back.
  await page.click('#run-next');
  await matched.waitFor();
  await page.click('#run-back');
  await page.click('#run-back');
  await page.selectOption('#run-wire', { label: 'Submit → Slot' });
  const shown = () => page.evaluate(() => [app._runView.run.index, app._runView.run.engine.step]);
  assert.deepEqual(await shown(), [cohort[1], 3]);
  const origin = await state();

  const choose = async name => {
    await page.locator('#profile-choices').getByRole('button', { name, exact: true }).click();
    await scan.waitFor();
  };
  // What the two sides say at every shared step: [attempted, moved] each.
  const readings = () => scan.evaluate(el => {
    const at = el.value, rows = [];
    const show = t => { el.value = t; el.dispatchEvent(new Event('input', { bubbles: true })); };
    for (let t = 1; t <= Number(el.max); t++) {
      show(t);
      rows.push([...document.querySelectorAll('#profile-sides strong')].map(s => [
        /attempted/.test(s.textContent) ? true : /waited/.test(s.textContent) ? false : null,
        Number(s.textContent.match(/Moved (\S+)/)[1])]));
    }
    show(at);
    return rows;
  });
  const scanAll = async () => {
    await all.click();
    await page.waitForFunction(() => app._runView.profile?.finished);
    const text = await counts.innerText();
    assert.equal(await counts.locator('b').innerText(),
      'Whole batch: all ' + total + ' runs, not just the ' + cohort.length + ' selected');
    assert.match(text, /Pairs differing on shared steps/);
    const ratios = [...text.matchAll(/(\d+)\/(\d+)/g)].map(m => [Number(m[1]), Number(m[2])]);
    assert.ok(ratios.length >= 3);
    for (const [, of] of ratios) assert.equal(of, total, 'counts cover the batch, not the ' + cohort.length + ' selected');
    return { text, ratios };
  };
  const wait = [false, 0], tried = [true, 0], sent = [true, 1];
  // Written out from the rules above, not read back from the comparison.
  for (const [name, label, rows, direct] of [
    ['Blocked', 'Different attempts · same amount', [[wait, wait], [tried, wait], [wait, tried]], false],
    ['Available', 'Same attempts · different amount', [[wait, wait], [tried, sent], [wait, wait]], true],
  ]) {
    await open.click();
    await choose(name);
    const compared = 'Run ' + (cohort[1] + 1);
    assert.equal(await identity.innerText(), compared);
    assert.ok(await resume.isHidden());
    assert.equal(await scan.getAttribute('max'), '3');
    assert.match(await page.innerText('#profile-status'), /5 \/ 3/);
    const { text } = await scanAll();
    assert.match(text, new RegExp(total + ' with unequal'));
    const groups = counts.getByRole('button').filter({ hasText: /attempts · / });
    assert.equal(await groups.count(), 1, name + ' belongs to one opposite group only');
    const example = (await groups.innerText()).match(/(\d+)\/\d+ · example run (\d+)/).slice(1).map(Number);
    assert.deepEqual(example, [total, 1]);
    assert.ok((await groups.innerText()).startsWith(label));
    await groups.click();
    await scan.waitFor();
    assert.equal(await page.evaluate(() => app._runView.profile.index), 0);
    assert.equal(await identity.innerText(), 'Example run 1 · outside selection');
    assert.equal(await resume.innerText(), 'Back to comparison · run ' + (cohort[1] + 1) + ' · step 3');
    assert.equal(await page.innerText('#profile-source'), 'Canvas: Default · run ' + (cohort[1] + 1) + ' · step 3');
    assert.equal(await scan.inputValue(), '2');
    assert.deepEqual(await readings(), rows);
    assert.deepEqual(await shown(), [cohort[1], 3], 'an example leaves the canvas where it was');
    if (!direct) {
      await resume.click();
      await scan.waitFor();
      assert.equal(await page.evaluate(() => app._runView.profile.index), cohort[1]);
      assert.equal(await identity.innerText(), compared);
      assert.ok(await resume.isHidden());
      assert.equal(await scan.inputValue(), '3');
      assert.equal(await page.innerText('#profile-choices [aria-pressed=true]'), name);
      assert.deepEqual(await readings(), rows);
    }
    // Once by way of the comparison, once straight from the example.
    await page.click('#profile-return');
    assert.equal(await state(), origin);
  }

  // No difference on shared steps, with equal ends and then with unequal ones.
  await open.click();
  for (const [name, steps] of [['Same', 5], ['Shorter', 3]]) {
    await choose(name);
    const rows = await readings();
    assert.equal(rows.length, steps);
    assert.ok(rows.some(([original]) => original[0]), 'the control has an attempt to compare');
    for (const [original, trial] of rows) assert.deepEqual(trial, original);
    const { text, ratios } = await scanAll();
    assert.ok(ratios.every(([n]) => n === 0));
    assert.equal(await counts.getByRole('button').count(), 0);
    assert.equal(/unequal/.test(text), name === 'Shorter');
  }
  await page.click('#profile-return');
  assert.equal(await state(), origin);

  // The arrows still follow the cohort, and the batch keeps its selection.
  await page.click('#run-next');
  await matched.waitFor();
  assert.deepEqual(await shown(), [cohort[2 % cohort.length], 3]);
  await page.click('#run-close');
  assert.equal(await selection(), selected);
};
