'use strict';

const { trialAtReturn } = require('./check-keep-experiment.cjs');

module.exports = async function checkReadingsFile(page, assert) {
  await trialAtReturn(page, assert);
  await page.click('#run-keep');
  await page.fill('#experiment-name', 'Shelf meets again');
  const rows = () => page.evaluate(() => app._experiments[0].rows);
  const expected = await rows();
  await page.click('#experiment-end');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#experiment-save')]);
  const name = download.suggestedFilename();
  assert.match(name, /\.readings\.json$/);
  const buffer = require('node:fs').readFileSync(await download.path());
  const file = JSON.parse(buffer);
  assert.equal(file.moment, 36, 'keep the chosen moment, not the later scrub position');
  assert.equal(file.rows.length, 4);
  assert.ok(file.rows.every(r => r.a.length === 39 && r.b.length === 39));
  assert.equal(file.nodes, undefined);
  // A shorter trial has a real end, not padded readings. No missing
  // samples, duplicate identifiers or invalid comparison moments.
  const checks = await page.evaluate(data => {
    const small = { ...data, at: 1, moment: 2, last: 2, horizon: 3,
      rows: [{ id: 'a', name: 'a', a: [0.123456789012345, 3], b: [4] }] };
    const row = small.rows[0];
    const bad = [{ moment: 3 }, { last: 5 }, { rows: [row, row] },
      { rows: [{ ...row, b: [null] }] }, { rows: [{ ...row, b: [Infinity] }] }];
    return [measuredExperiment(small).rows[0].a[0], bad.every(change => {
      try { measuredExperiment({ ...small, ...change }); return false; } catch { return true; }
    })];
  }, file);
  assert.deepEqual(checks, [0.123456789012345, true]);

  await page.reload({ waitUntil: 'domcontentloaded' });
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
  const current = () => page.evaluate(() => JSON.stringify([app.engine.captureState(), app._undoStack, app._redoStack, localStorage]));
  const before = await current();
  const open = async (bytes, filename = name) => {
    await page.click('#btn-file-menu');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
    await chooser.setFiles({ name: filename, mimeType: 'application/json', buffer: bytes });
  };
  assert.equal(await page.evaluate(() => app._experiments.length), 0);
  await open(buffer);
  await page.waitForSelector('#experiments-modal');
  assert.deepEqual(await rows(), expected);
  assert.equal(await page.inputValue('#experiment-name'), 'Shelf meets again');
  assert.ok(await page.locator('#experiment-name').evaluate(el => el.readOnly));
  assert.equal(await page.inputValue('#experiment-scan'), '36');
  assert.match(await page.innerText('#experiment-readings'), /67 → 69/);
  await page.click('#experiment-end');
  assert.match(await page.innerText('#experiment-readings'), /93 → 95/);
  await page.click('#experiments-close');

  await open(Buffer.from(JSON.stringify({ ...file, version: 99 })), 'renamed.json');
  await page.waitForFunction(() => document.querySelector('#app-toast')?.textContent.includes('Unsupported readings'));
  file.rows[0].b.pop();
  await open(Buffer.from(JSON.stringify(file)));
  await page.waitForFunction(() => document.querySelector('#app-toast')?.textContent.includes('incomplete experiment'));
  assert.equal(await page.evaluate(() => app._experiments.length), 1);
  assert.deepEqual(await rows(), expected);
  assert.equal(await current(), before);
  assert.equal(await page.evaluate(() => window.measuredSteps), 0);
};
