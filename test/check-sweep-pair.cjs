'use strict';

module.exports = async function checkSweepPair(page, assert) {
  const model = `economy v1
param flip = 0
register Draw @ 120,150 = "randomInt(0,8)"
register Result @ 360,150 = "flip == 0 ? (Draw < 4 ? 0 : 1) : (Draw < 4 ? 1 : 0)"
source Feed @ 120,250
pool Stock @ 360,250 goal >= 4
register Temp @ 420,280 = "step == 1 ? flip : 0"
register Late @ 540,280 = "step == 3 ? 1 : 0"
Feed -> Stock : (flip + 1)`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'paired.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Result'}).first().waitFor();
  await page.click('[data-tab="sweep"]');
  for (const [id, value] of Object.entries({runs:8, steps:1, seed:'case207', 'sweep-from':0, 'sweep-to':1, 'sweep-count':2})) {
    await page.fill('#mc-' + id, String(value));
  }
  await page.click('#mc-sweep-run');
  const button = page.locator('.sweep-pair[data-row="1"]');
  await button.focus();
  assert.equal(await button.textContent(), '0');
  assert.equal(await button.getAttribute('data-split'), '↓ 4  ↑ 4');
  await button.press('Enter');
  const panel = page.locator('.sweep-detail');
  const find = panel.locator('.sweep-find'), note = panel.locator('.sweep-progress');
  assert.ok(await find.isHidden());
  assert.ok(await panel.getByRole('group', { name: 'Runs by final value' }).isVisible());
  assert.deepEqual(await panel.locator('.sweep-group').allTextContents(), ['Lower 4','Same 0','Higher 4']);
  assert.ok(await panel.getByText('Same 0').isDisabled());
  assert.match(await panel.locator('.run').textContent(), /Run 2 /);
  assert.equal(await panel.locator('output').textContent(), 'Step 1 · 1 → 0');
  await panel.getByText('Higher 4').click();
  assert.match(await panel.locator('.run').textContent(), /Run 1 /);
  assert.equal(await panel.locator('output').textContent(), 'Step 1 · 0 → 1');
  await panel.locator('input').press('ArrowLeft');
  assert.match(await panel.locator('output').textContent(), /^Step 0 /);
  const replay = panel.getByRole('button', { name: 'Replay flip = 1, run 1' });
  await replay.press('Enter');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  assert.equal(await page.inputValue('#run-step'), '0');
  assert.equal(await page.innerText('#run-seed'), 'flip = 1 · Batch seed case207');
  await page.click('#run-close');
  assert.ok(await replay.evaluate(b => b === document.activeElement));
  await panel.locator('.next').click();
  const third = await panel.locator('output').textContent();
  assert.equal(third, 'Step 1 · 0 → 1');
  await panel.locator('.sweep-back').click();
  assert.ok(await button.evaluate(b => b === document.activeElement));
  await button.click();
  assert.match(await panel.locator('.run').textContent(), /Run 3 /);
  await panel.locator('input').press('Home');
  await panel.locator('.sweep-back').click();
  await page.locator('.sweep-pair[data-row="0"]').click();
  assert.equal(await panel.locator('[aria-pressed=true]').textContent(), 'Same 8');
  assert.match(await panel.locator('.run').textContent(), /Run 3 · 3\/8/);
  assert.equal(await panel.locator('input').inputValue(), '0');
  await find.evaluate(b => { b.click(); b.click(); });
  assert.match(await note.innerText(), /Stopped · 0\/8/);
  await find.click();
  await note.filter({hasText:'8/8 checked'}).waitFor();
  assert.match(await note.innerText(), /No split on shared steps/);
  assert.equal(await panel.locator('input').inputValue(), '0');
  await page.click('[data-tab="batch"]');
  await page.click('[data-tab="sweep"]');
  assert.equal(await panel.locator('[aria-pressed=true]').textContent(), 'Same 8');
  await page.fill('#mc-runs', '1000');
  await page.fill('#mc-steps', '500');
  await page.evaluate(() => {
    document.querySelector('#mc-sweep-run').click();
    document.querySelector('#mc-cancel').click();
  });
  await panel.waitFor();
  await panel.locator('.sweep-back').click();
  await button.click();
  assert.match(await panel.locator('.run').textContent(), /Run 3 · 2\/4/);
  assert.equal(await panel.locator('input').inputValue(), '0');
  assert.equal(await panel.locator('[aria-pressed=true]').textContent(), 'Higher 4');
  await panel.locator('input').press('End');
  assert.equal(await panel.locator('output').textContent(), third);
  await panel.locator('.sweep-back').click();
  await page.fill('#mc-runs', '1');
  await page.fill('#mc-steps', '1');
  await page.click('#mc-sweep-run');
  await button.click();
  assert.equal(await panel.locator('[aria-pressed=true]').textContent(), 'Higher 1');
  // An inconsistent stored ending must never produce a scrubber.
  await panel.locator('.sweep-back').click();
  await page.evaluate(() => { window.app._sweepLast.results[1].nodes[1].samples[0] = 99; });
  await button.click();
  assert.match(await panel.locator('.trace').textContent(), /Could not verify/);
  assert.equal(await panel.locator('input').count(), 0);
  assert.equal(await panel.locator('.trace button').count(), 0);
  await panel.locator('.sweep-back').click();
  await page.fill('#mc-steps', '5');
  await page.click('#mc-sweep-run');
  await page.locator('.sweep-pair[data-row="2"]').click();
  assert.equal(await panel.locator('output').textContent(), 'Step 4 · 4 → ended at 2');
  assert.deepEqual(await panel.locator('.sweep-marks button').allTextContents(), ['1 · Stock']);
  assert.match(await panel.locator('.sweep-marks').textContent(), /match through step 2/);
  assert.ok(await replay.isDisabled());
  await panel.locator('.sweep-keep').click();
  assert.match(await page.innerText('#experiment-readings'), /4 → ended at 2/);
  await page.locator('#experiment-readings .sweep-marks button').click();
  assert.equal(await page.inputValue('#experiment-scan'), '1');
  assert.match(await page.innerText('#experiment-readings'), /1 → 2/);
  await page.click('#experiments-close');
  await panel.locator('input').press('ArrowLeft');
  await panel.locator('input').press('ArrowLeft');
  assert.equal(await panel.locator('output').textContent(), 'Step 2 · 2 → 4');
  await replay.click();
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  assert.equal(await page.inputValue('#run-step'), '2');
  await page.selectOption('#run-wire', {label:'Feed → Stock'});
  assert.match(await page.innerText('#run-why-text'), /Sent 2\/2/);
  await page.click('#run-close');
  assert.equal(await panel.locator('input').inputValue(), '2');
  await panel.locator('.sweep-back').click();
  await page.locator('.sweep-pair[aria-label^="Late,"]').click();
  await find.click();
  await note.filter({hasText:'1/1 checked'}).waitFor();
  assert.match(await note.innerText(), /No split on shared steps.*different lengths/);
  await panel.locator('.sweep-back').click();
  await page.locator('.sweep-pair[aria-label^="Temp,"]').click();
  await find.press('Enter');
  await note.filter({hasText:'split at step 1'}).waitFor();
  assert.equal(await panel.locator('output').innerText(), 'Step 1 · 0 → 1');
  await panel.locator('.sweep-back').click();
  await page.evaluate(() => { app._sweepLast.results[1].nodes[0].samples[0] = 99; });
  await page.locator('.sweep-pair[aria-label^="Temp,"]').click();
  await find.click();
  await note.filter({hasText:'Could not verify'}).waitFor();
  assert.match(await note.innerText(), /0\/1 checked/);
  assert.equal(await panel.locator('input').count(), 0);
};
