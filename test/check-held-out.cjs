'use strict';

module.exports = async function checkHeldOut(page, assert) {
  const modal = page.locator('#experiments-modal');
  const box = modal.locator('#experiment-observations');
  const current = box.locator('.held-current');
  const button = name => box.getByRole('button', {name, exact:true});
  const open = async data => {
    await page.click('#btn-file-menu');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
    await picker.setFiles({name:'test.readings.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data))});
    await modal.waitFor();
  };
  const attach = async (text, replace = false, target = null, review = false) => {
    const start = button(replace ? 'Replace observations' : 'Compare observations…');
    if (target) await start.click();
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), (target ? button(target) : start).click()]);
    await picker.setFiles({name:'private.csv', mimeType:'text/csv', buffer:Buffer.from(text)});
    await box.getByRole('radio', {name:'count', exact:true}).check();
    if (review) return;
    await button(replace ? 'Apply replacement' : 'Compare').click();
  };
  const save = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#experiment-save')]);
    return JSON.parse(require('node:fs').readFileSync(await file.path(), 'utf8'));
  };
  const before = () => page.evaluate(() => JSON.stringify([app.engine.captureState(), app._undoStack, app._redoStack, localStorage]));
  const unchanged = await before();
  const common = {format:'simulations.readings', model:'Shop', seed:'s', name:'Orders',
    recorded:'2026-01-01T00:00:00Z', run:1};
  const base = { ...common, version:1, at:2, last:5, horizon:6, moment:3, edits:'rate 0 → 1',
    rows:[{id:'q', name:'Queue', a:[0,0,0,0], b:[0,0,0]},
      {id:'s', name:'Sales', a:[0,1,2,3], b:[1,2,3]}] };
  await open(base);
  await attach('step,count,omit\n0,1,private\n3,0,x\n4,?,x\n6,9,x', false, 'Sales');
  assert.match(await current.textContent(), /Observed 0 · Original 0 · Trial 1/);
  const prev = button('Previous observation'), next = button('Next observation');
  assert(await prev.isDisabled(), 'outside step zero must not be reachable');
  assert.match(await next.textContent(), /6/);
  await next.click();
  assert.match(await current.textContent(), /Step 6 · Observed 9 · Original 3 · Trial ended/);
  assert(await next.isDisabled());
  await prev.click();
  assert.match(await current.textContent(), /Step 3 · Observed 0/);
  const scores = box.locator('.held-score');
  assert.match(await scores.first().textContent(), /2\/4 compared · 1 differ.*1 absent step · 1 missing cell · 1 row outside/);
  assert.match(await scores.last().textContent(), /1\/3 compared · 1 differ/);
  await button('Original first difference at step 6').click();
  assert.match(await current.textContent(), /Observed 9 · Original 3 · Trial ended/);
  assert.doesNotMatch(await page.innerText('#experiment-readings'), /undefined|NaN/);
  await page.locator('#experiment-scan').press('ArrowLeft');
  assert.match(await current.textContent(), /Step 5 · Observed no row/);
  await page.locator('#experiment-scan').press('ArrowLeft');
  assert.match(await current.textContent(), /Step 4 · Observed missing/);
  await button('Trial first difference at step 3').click();
  await attach('step,count\n1,0', true, 'Sales');
  assert.equal(await box.getByText('No overlap', {exact:true}).count(), 2);
  assert(await box.locator('.held-nav').isHidden());
  await button('Undo attachment change').click();
  assert.match(await current.textContent(), /Observed 0/);
  const saved = await save();
  assert.deepEqual(saved.rows, base.rows);
  const { readAt, ...values } = saved.heldOut;
  assert.equal(new Date(readAt).toISOString(), readAt);
  assert.deepEqual(values, {target:'s',column:'count',rows:[[0,1],[3,0],[4,null],[6,9]]});
  assert.doesNotMatch(JSON.stringify(saved), /private|omit|previousHeldOut/);
  await button('Detach').click();
  assert.equal((await save()).heldOut, undefined);
  await page.click('#experiments-close');
  await open(saved);
  assert.match(await current.textContent(), /Original 0 · Trial 1/);
  await page.click('#experiments-close');
  // Older files have no read time. Preview must not replace their rows
  // or consume undo until applied. A smaller error count can hide lost data.
  const old = {...base, moment:4, last:6, horizon:7,
    rows:[{id:'s', name:'Sales', a:[1,0,1,3,2], b:[0,2,3,3]}],
    heldOut:{target:'s', column:'count', rows:[[3,1],[4,0],[5,1],[6,3]]}};
  await open(old);
  assert.match(await box.innerText(), /File read time unknown/);
  const revision = box.locator('.observation-revision');
  const apply = button('Apply replacement');
  await attach('step,count\n6,3\n3,1\n4,0\n5,1', true, null, true);
  assert(await apply.isDisabled());
  assert.equal(await revision.textContent(), 'No changes');
  await box.getByLabel('Unit: count').fill('USD');
  assert.match(await revision.innerText(), /Mapping: Sales \/ count → Sales \/ count_USD/);
  assert(await apply.isEnabled());
  await button('Cancel').click();
  assert.deepEqual((await save()).heldOut, old.heldOut);
  await page.locator('#experiment-scan').press('ArrowLeft');
  await attach('step,count\n3,0\n4,?\n6,3\n7,2', true, null, true);
  assert.match(await revision.innerText(), /1 added · 1 removed · 2 changed/);
  assert.match(await revision.innerText(), /4\/4 compared, 3 mismatches → 2\/4 compared, 0 mismatches/);
  assert.equal(await revision.locator('pre').textContent(),
    'Step 3   1 → 0\nStep 4   0 → missing\nStep 5   1 → no row\nStep 7   no row → 2');
  assert.deepEqual((await save()).heldOut, old.heldOut);
  await apply.click();
  const revised = await save();
  assert.deepEqual(revised.rows, old.rows);
  assert.equal(revised.moment, 4);
  assert.deepEqual(revised.heldOut.rows, [[3,0],[4,null],[6,3],[7,2]]);
  assert.equal(new Date(revised.heldOut.readAt).toISOString(), revised.heldOut.readAt);
  await button('Undo attachment change').click();
  assert.equal(await page.inputValue('#experiment-scan'), '3');
  assert.deepEqual((await save()).heldOut, old.heldOut);
  await page.click('#experiment-moment');
  assert.match(await current.textContent(), /Step 4 · Observed 0/);
  await page.click('#experiments-close');
  await open(revised);
  assert.deepEqual((await save()).heldOut, revised.heldOut);
  assert.match(await current.textContent(), /Step 4 · Observed missing/);
  await page.click('#experiments-close');
  const sweep = { ...common, version:2, origin:'sweep-reset', runs:1, moment:0, horizon:2, parameter:'price',
    settings:[3,5], reading:'Sales', counts:[0,1,0], ends:[1,2], paths:[[0,0],[1,0,0]],
    drawsMatched:true, drawStep:null, decision:null };
  await open(sweep);
  await attach('step,count\n0,0\n1,0\n2,0');
  assert.match(await scores.first().textContent(), /2\/2 compared · 0 differ/);
  await button('price 5 first difference at step 0').click();
  assert.match(await current.textContent(), /Observed 0 · price 3 0 · price 5 1/);
  await next.focus();
  await next.press('Enter'); await next.press('Enter');
  assert.match(await current.textContent(), /Step 2 · Observed 0 · price 3 ended · price 5 0/);
  assert(await next.isDisabled());
  assert(await next.evaluate(el => el === document.activeElement));
  await page.click('#experiment-moment');
  assert.match(await current.textContent(), /Step 0 · Observed 0/);
  const swept = await save();
  assert.deepEqual(swept.paths, sweep.paths);
  await page.click('#experiments-close');
  await open(swept);
  assert.match(await scores.last().textContent(), /3\/3 compared · 1 differ/);
  assert.equal(await before(), unchanged);
  const rejects = await page.evaluate(file => {
    const size = app._experiments.length;
    for (const heldOut of [null, {...file.heldOut, readAt:42}, {...file.heldOut, target:'unknown'}, {...file.heldOut,rows:[[1,1],[1,2]]},
      {...file.heldOut,rows:[[1,'0']]}, {...file.heldOut,rows:[[1,1,2]]}]) {
      try { app._openReadings({...file,heldOut}, {size:100}); } catch { continue; }
      return false;
    }
    return size === app._experiments.length;
  }, saved);
  assert(rejects);
};
