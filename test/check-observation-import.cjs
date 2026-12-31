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
};
