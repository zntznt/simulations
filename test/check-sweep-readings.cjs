'use strict';

module.exports = async function checkSweepReadings(page, assert) {
  const panel = page.locator('.sweep-detail'), scan = page.locator('#experiment-scan');
  const save = async (name, step) => {
    await panel.locator('.sweep-keep').click();
    assert.equal(await scan.inputValue(), String(step));
    await page.fill('#experiment-name', name);
    await page.click('#experiment-end');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#experiment-save')]);
    const buffer = require('node:fs').readFileSync(await download.path());
    const data = JSON.parse(buffer);
    assert.equal(data.version, 2);
    assert.equal(data.moment, step);
    assert.equal(data.run, 7);
    assert.equal(data.seed, 'pool');
    assert.equal(data.reading, 'twoPlus');
    assert.equal(data.nodes, undefined);
    assert.deepEqual(data.settings, [5,6]);
    await page.click('#experiments-close');
    assert.equal(await panel.locator('input').inputValue(), String(step));
    return {name:download.suggestedFilename(), mimeType:'application/json', buffer};
  };
  await page.click('#btn-library');
  await page.click('#lib-tab-templates');
  await page.getByRole('button', {name:'Load Dice Pool',exact:true}).click();
  await page.click('#guard-confirm');
  await page.click('[data-tab=sweep]');
  await page.selectOption('#mc-sweep-param','dice');
  for (const [k,v] of Object.entries({runs:200, steps:10, seed:'pool', 'sweep-from':5, 'sweep-to':6, 'sweep-count':2})) {
    await page.fill('#mc-' + k, String(v));
  }
  const inspect = async () => {
    await page.click('#mc-sweep-run');
    await page.locator('.sweep-pair[aria-label^="twoPlus,"]').click();
    await panel.locator('.sweep-keep').waitFor();
  };
  await inspect();
  await panel.locator('.sweep-marks button').last().click();
  const ordinary = await save('Ordinary', 4);
  await panel.locator('.sweep-marks button').first().click();
  const reset = await save('Reset', 0);
  await page.locator('#canvas .node').filter({hasText:'successes'}).first().click();
  const field = page.getByPlaceholder('e.g. growth_rate * size');
  await field.fill('binomial(5, hits / sides) + (dice - 5) * binomial(1, hits / sides)');
  await field.press('Tab');
  await inspect();
  await panel.locator('.sweep-group').nth(1).click();
  for (let n=0; n<5; n++) await panel.locator('.next').click();
  await panel.locator('input').press('Home');
  for (let n=0; n<4; n++) await panel.locator('input').press('ArrowRight');
  const held = await save('Held five', 4);

  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.app?.engine);
  await page.evaluate(() => {
    app._clearAll();
    app._demoQueue();
    app.engine.reset();
    app.engine.doStep();
    app.renderer.render();
    app._commit();
    window.measuredSteps = 0;
    const step = SimEngine.prototype.doStep;
    SimEngine.prototype.doStep = function () { window.measuredSteps++; return step.call(this); };
  });
  const state = () => page.evaluate(() => JSON.stringify([app.engine.captureState(), app._undoStack, app._redoStack, localStorage]));
  const before = await state();
  const load = async file => {
    await page.click('#btn-file-menu');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),page.click('#btn-load')]);
    await chooser.setFiles(file);
  };
  await load(ordinary);
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '4');
  assert.match(await page.innerText('#experiment-source'), /From reset · dice 5 → 6 · batch seed pool · run 7 of 200 .*Final values: Lower 42 · Same 101 · Higher 57/);
  assert.match(await page.innerText('#experiment-readings'), /1 → 0/);
  await page.locator('#experiment-readings .sweep-marks button').first().click();
  assert.equal(await scan.inputValue(), '0');
  assert.match(await page.innerText('#experiment-readings'), /1 → 1/);
  await page.click('#experiment-moment');
  assert.equal(await scan.inputValue(), '4');
  await page.click('#experiments-close');
  await load(reset);
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '0');
  await page.click('#experiments-close');
  await load(held);
  await scan.waitFor();
  assert.equal(await scan.inputValue(), '4');
  assert.match(await page.innerText('#experiment-readings'), /0 → 0/);
  assert.match(await page.innerText('#experiment-readings'), /match through step 10/);
  await page.locator('#experiment-readings .sweep-marks button').first().click();
  assert.equal(await scan.inputValue(), '2');
  await page.click('#experiments-close');

  const rejected = await page.evaluate(data => [
    {moment:-1}, {run:201}, {counts:[0,200,0]}, {drawStep:11}, {drawsMatched:true},
    {decision:{step:0,label:'impossible'}}, {settings:[5,5]}, {ends:[10,9]}, {paths:[data.paths[0], [null]]}
  ].every(change => {
    try { measuredSweep({...data,...change}); return false; } catch { return true; }
  }), JSON.parse(ordinary.buffer));
  assert.ok(rejected);
  const bad = JSON.parse(ordinary.buffer);
  bad.paths[0].pop();
  await load({...ordinary, buffer:Buffer.from(JSON.stringify(bad))});
  await page.waitForFunction(() => document.querySelector('#app-toast')?.textContent.includes('incomplete sweep'));
  assert.equal(await page.evaluate(() => app._experiments.length), 3);
  assert.equal(await state(), before);
  assert.equal(await page.evaluate(() => window.measuredSteps), 0);
};
