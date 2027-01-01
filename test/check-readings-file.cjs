'use strict';

module.exports = async function checkReadingsFile(page, assert) {
  // Start where the model is found. Don't inject a diagram, batch or cursor.
  await page.click('#btn-library');
  await page.click('#lib-tab-templates');
  await page.getByRole('button', { name: 'Load When does the shelf run dry?' }).click();
  await page.click('#guard-confirm');
  if (await page.isVisible('[data-tab=batch]')) await page.click('[data-tab=batch]');
  else {
    await page.click('#btn-analysis-menu');
    await page.click('#btn-batch');
  }
  await page.fill('#mc-runs', '200');
  await page.fill('#mc-steps', '50');
  await page.fill('#mc-seed', 'stock');
  await page.click('#mc-run');
  await page.locator('#mc-outcomes tbody tr').filter({ hasText: 'Sales' }).locator('button').first().click();
  await page.selectOption('#mc-at', { label: 'step 11' });
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', { exact: true }).waitFor();
  assert.equal(await page.inputValue('#run-no'), '110');
  const wire = async (label, reason) => {
    await page.selectOption('#run-wire', { label });
    assert.match(await page.innerText('#run-why-text'), reason);
  };
  await wire('Restock → Shelf', /chance missed/);
  await wire('Shelf → Sales', /Sent 2\/2/);
  await page.click('#run-forward');
  await wire('Shelf → Sales', /Stock 0/);
  await wire('Restock → Shelf', /Sent 5\/5/);
  await page.click('#run-back');
  await page.getByRole('button', { name: 'Try after step 11' }).click();
  await page.getByLabel('Trial delivery', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Shelf · Return 36', exact: true }).click();
  const recorded = await page.innerText('#run-evidence');
  assert.match(recorded, /chance missed/);
  await page.click('#run-keep');
  const evidence = page.locator('#experiment-evidence');
  assert.equal(await evidence.innerText(), recorded);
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
  assert.equal(file.evidence.step, 36);
  assert.equal(file.evidence.wire, file.rows.find(r => r.wire).id);
  assert.ok(file.rows.every(r => r.a.length === 39 && r.b.length === 39));
  assert.equal(file.nodes, undefined);
  // A shorter trial has a real end, not padded readings. No missing
  // samples, duplicate identifiers or invalid comparison moments.
  const checks = await page.evaluate(data => {
    const small = { ...data, evidence: undefined, at: 1, moment: 2, last: 2, horizon: 3,
      rows: [{ id: 'a', name: 'a', a: [0.123456789012345, 3], b: [4] }] };
    const row = small.rows[0];
    const invalid = [null, { step: 37 }, { wire: 'other' }, { original: ' ' }, { trial: 42 }, { trial: 'a'.repeat(4097) }];
    for (const patch of invalid) {
      const evidence = patch && { ...data.evidence, ...patch };
      try { measuredExperiment({ ...data, evidence }); } catch { continue; }
      throw Error('Invalid wire evidence accepted');
    }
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
  assert.equal(await evidence.innerText(), recorded);
  assert.match(await page.innerText('#experiment-readings'), /67 → 69/);
  await page.click('#experiment-end');
  assert.match(await page.innerText('#experiment-readings'), /93 → 95/);
  assert.ok(await evidence.isHidden());
  await page.click('#experiment-moment');
  assert.equal(await evidence.innerText(), recorded);
  await page.click('#experiments-close');

  await open(Buffer.from(JSON.stringify({ ...file, version: 99 })), 'renamed.json');
  await page.waitForFunction(() => document.querySelector('#app-toast')?.textContent.includes('Unsupported readings'));
  file.rows[0].b.pop();
  await open(Buffer.from(JSON.stringify(file)));
  await page.waitForFunction(() => document.querySelector('#app-toast')?.textContent.includes('incomplete experiment'));
  assert.equal(await page.evaluate(() => app._experiments.length), 1);
  assert.deepEqual(await rows(), expected);
  const legacy = JSON.parse(buffer);
  delete legacy.evidence;
  await open(Buffer.from(JSON.stringify(legacy)));
  await page.waitForSelector('#experiments-modal');
  assert.equal(await evidence.count(), 0);
  await page.click('#experiments-close');
  const literal = JSON.parse(buffer);
  literal.evidence.trial = '<b>plain text</b>';
  await open(Buffer.from(JSON.stringify(literal)));
  await evidence.waitFor();
  assert.match(await evidence.innerText(), /<b>plain text<\/b>/);
  assert.equal(await evidence.locator('b').count(), 0);
  await page.click('#experiments-close');

  // Attach synthetic observations to the prediction the editor really saved.
  const box = page.locator('#experiment-observations');
  const button = label => box.getByRole('button', { name: label, exact: true });
  const score = box.locator('.held-score').last();
  const save = async () => {
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#experiment-save')]);
    return JSON.parse(require('node:fs').readFileSync(await saved.path(), 'utf8'));
  };
  const prediction = JSON.parse(buffer);
  const sales = prediction.rows.find(r => !r.wire && r.name === 'Sales');
  const observed = [35, 36, 37].map(t => [t, sales.b[t - prediction.at - 1] + (t === 36 ? 1 : 0)]);
  await open(buffer);
  await button('Compare observations…').click();
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button('Sales').click()]);
  await picker.setFiles({ name: 'synthetic.csv', mimeType: 'text/csv',
    buffer: Buffer.from('step,count\n' + observed.map(r => r.join(',')).join('\n')) });
  await box.getByRole('radio', { name: 'count', exact: true }).check();
  await button('Compare').click();
  assert.match(await score.textContent(), /3\/39 compared · 1 differs/);
  const attached = await save();
  const { heldOut, ...unchanged } = attached;
  assert.deepEqual(unchanged, prediction);
  assert.equal(heldOut.target, sales.id);
  assert.deepEqual(heldOut.rows, observed);
  await page.click('#experiments-close');
  assert.equal(await current(), before);
  assert.equal(await page.evaluate(() => window.measuredSteps), 0);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.app?.engine);
  assert.equal(await page.evaluate(() => app._experiments.length), 0);
  await open(Buffer.from(JSON.stringify(attached)));
  assert.match(await score.textContent(), /3\/39 compared · 1 differs/);
  await button('Trial first difference at step 36').click();
  assert.match(await box.locator('.held-current').textContent(), /^Step 36 · Observed 70 · Original 67 · Trial 69$/);
  assert.deepEqual(await save(), attached);
};
