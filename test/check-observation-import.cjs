'use strict';

module.exports = async function checkObservationImport(page, assert) {
  await page.evaluate(() => {
    app._clearAll(); app._closeFeature();
    app.diagram.loadJSON(dslParse('economy v1\npool Original = 4'));
    app.engine.reset(); app.renderer.render(); app._commit();
  });
  await page.click('#diagram-rail [data-feature="vars"]');
  const panel = page.locator('#props-content');
  const load = async (body, ext = 'csv') => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'),
      panel.getByText('Import observations…', {exact:true}).click()]);
    await picker.setFiles({name:'private-path.' + ext, mimeType:ext === 'csv' ? 'text/csv' : 'application/json', buffer:Buffer.from(body)});
    await panel.getByLabel('Observation name').waitFor();
  };
  const snapshot = () => page.evaluate(() => app._snapshot());
  const before = await snapshot();
  const apply = panel.getByRole('button', {name:'Apply & reset', exact:true});
  await load('step,cost\n1,5\n1,=3+4');
  await panel.getByRole('checkbox', {name:'cost'}).check();
  assert(await apply.isDisabled());
  assert.match(await panel.locator('pre').textContent(), /Duplicate step/);
  await panel.getByText('Sort errors by column').click();
  assert.match(await panel.locator('pre').textContent(), /Expected number/);
  await panel.getByText('Cancel', {exact:true}).click();
  assert.equal(await snapshot(), before);
  await load('\uFEFFDay,"Price, USD",Qty,Notes\r\n3,,6,"not\nsaved"\r\n1,12,0,"private ""note"""\r\n');
  await panel.getByRole('button', {name:'Step: Day'}).click();
  await panel.getByRole('checkbox', {name:'Price, USD'}).check();
  await panel.getByLabel('Alias: Price, USD').fill('cost');
  await panel.getByLabel('Unit: Price, USD').fill('USD');
  await panel.getByRole('checkbox', {name:'Qty'}).check();
  assert.equal(await panel.locator('pre').textContent(), 'step cost_USD Qty\n1 12 0\n3 ? 6');
  assert.equal(await snapshot(), before);
  await apply.click();
  const saved = JSON.parse(await snapshot());
  assert(saved.meta.blockSharing);
  assert.deepEqual(saved.customVars[0].rows, [[1,12,0],[3,null,6]]);
  assert.doesNotMatch(JSON.stringify(saved), /private-path|private |Notes|Price, USD/);
  assert.equal(await page.evaluate(() => app._encodeDiagram()), null);
  await page.click('#btn-undo');
  const undone = JSON.parse(await snapshot());
  assert(!undone.customVars && !undone.meta.blockSharing);
  await page.click('#btn-redo');
  assert(JSON.parse(await snapshot()).meta.blockSharing);
  if (!await panel.getByText('Import observations…', {exact:true}).isVisible())
    await page.click('#diagram-rail [data-feature="vars"]');
  await load('[{"step":2,"count":0},{"step":4,"count":null},{"step":7}]', 'json');
  await panel.getByRole('checkbox', {name:'count'}).check();
  await apply.click();
  assert.deepEqual(JSON.parse(await snapshot()).customVars[1].rows, [[2,0],[4,null],[7,null]]);

  // A local model whose registers name the series before it is imported.
  // Visible controls only, and no navigation, so this also passes offline.
  const formulas = { Recorded:'Visits', Count:'Visits_count', CountKnown:'Visits_count_known',
    Cost:'Visits_cost_USD', CostKnown:'Visits_cost_USD_known' };
  const model = 'economy v1\n' + Object.entries(formulas).map(([k, f]) => `register ${k} = "${f}"`).join('\n');
  const fileMenu = async id => { await page.click('#btn-file-menu'); await page.click(id); };
  const blank = async () => {
    await fileMenu('#btn-new');
    await page.click('#guard-confirm');
    await page.waitForFunction(() => !app.diagram.nodes.size);
    assert.equal(await page.evaluate(() => app.diagram.linksBlocked), false);
  };
  const open = async (name, mimeType, buffer) => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), fileMenu('#btn-load')]);
    await picker.setFiles({name, mimeType, buffer});
    await page.waitForFunction(() => app.diagram.nodes.size === 5);
    assert.deepEqual(await page.evaluate(() =>
      Object.fromEntries([...app.diagram.nodes.values()].map(n => [n.label, n.formula]))), formulas);
  };
  // Recorded, Count, CountKnown, Cost, CostKnown. Step 1 measured a zero count,
  // step 2 has no row, and step 3 has a row whose cost is missing.
  const expected = [[0,0,0,0,0], [1,0,1,12,1], [0,0,0,0,0], [1,6,1,0,0], [0,0,0,0,0]];
  const registers = async step => {
    await page.waitForFunction(k => document.getElementById('step-counter').textContent === 'Step ' + k, step);
    // What the canvas prints must be what the engine holds.
    await page.waitForFunction(() => [...app.diagram.nodes.values()].every(n =>
      document.querySelector(`#canvas [data-id="${n.id}"] .n-count`)?.textContent === String(n.value)));
    const values = await page.evaluate(names =>
      names.map(k => [...app.diagram.nodes.values()].find(n => n.label === k).value), Object.keys(formulas));
    assert.deepEqual(values, expected[step], 'registers at step ' + step);
  };
  const play = async () => {
    await registers(0);
    for (let step = 1; step <= 4; step++) { await page.click('#btn-step'); await registers(step); }
  };
  const sharingBlocked = async () => {
    assert(await page.evaluate(() => app.diagram.linksBlocked));
    await page.click('#btn-file-menu');
    assert.equal(await page.textContent('#btn-share'), 'Share link blocked');
    assert.equal(await page.textContent('#btn-embed'), 'Embed code blocked');
    await page.click('#btn-share');
    await page.waitForFunction(() => document.querySelector('#app-toast')?.textContent
      .startsWith('Links and embeds blocked for this diagram.'));
    assert.deepEqual(await page.evaluate(() => Promise.all([app._encodeDiagram(), app._embedCode()])), [null, null]);
  };
  // The unchecked column, its cells and the CSV name may not be kept anywhere.
  const unchosen = /operator_note|SENTINEL|private-path/;
  const nothingUnchosen = async () => assert.doesNotMatch(await page.evaluate(() =>
    JSON.stringify([app._snapshot(), app._undoStack, app._redoStack, {...localStorage}])), unchosen);

  await blank();
  await open('visits.econ', 'text/plain', Buffer.from(model));
  if (!await panel.getByText('Import observations…', {exact:true}).isVisible())
    await page.click('#diagram-rail [data-feature="vars"]');
  await load('step,count,cost,operator_note\n1,0,12,SENTINEL_A\n3,6,,SENTINEL_B\n');
  await panel.getByLabel('Observation name').fill('Visits');
  await panel.getByRole('checkbox', {name:'count', exact:true}).check();
  await panel.getByRole('checkbox', {name:'cost', exact:true}).check();
  await panel.getByLabel('Unit: cost', {exact:true}).fill('USD');
  assert.equal(await panel.getByRole('checkbox', {name:'operator_note'}).isChecked(), false);
  assert.equal(await panel.locator('pre').textContent(), 'step count cost_USD\n1 0 12\n3 6 ?');
  await apply.click();
  await play();
  await sharingBlocked();
  await nothingUnchosen();

  // The bytes the browser saved, not a snapshot of the page.
  const [download] = await Promise.all([page.waitForEvent('download'), fileMenu('#btn-save')]);
  assert.match(download.suggestedFilename(), /\.json$/);
  const bytes = require('node:fs').readFileSync(await download.path());
  assert.doesNotMatch(bytes.toString(), unchosen);
  const series = data => data.customVars.map(({name, kind, columns, rows}) => ({name, kind, columns, rows}));
  const visits = [{name:'Visits', kind:'series', columns:['count', 'cost_USD'], rows:[[1,0,12],[3,6,null]]}];
  const file = JSON.parse(bytes);
  assert.equal(file.meta.blockSharing, true);
  assert.deepEqual(series(file), visits);

  const [run] = await Promise.all([page.waitForEvent('download'), fileMenu('#btn-export-csv')]);
  const csv = require('node:fs').readFileSync(await run.path(), 'utf8').trim().split(/\r?\n/);
  assert.equal(csv.shift(), ['step', ...Object.keys(formulas)].join(','));
  assert.deepEqual(csv, expected.map((row, step) => [step, ...row].join(',')));

  // New clears the block and the series, so both can only come from the file.
  await blank();
  await open(download.suggestedFilename(), 'application/json', bytes);
  assert.deepEqual(series(JSON.parse(await snapshot())), visits);
  await play();
  await sharingBlocked();
  await nothingUnchosen();
};
