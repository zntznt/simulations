'use strict';

// The small dialog shares a result slot. Replacing or cancelling there must
// not relabel a result, lose a different instrument's run, or lose its cohort.
module.exports = async function checkPaneIntegrity(page, assert) {
  const tab = mode => page.click('#dock-bar [data-tab=' + mode + ']');
  const run = async button => {
    await page.click(button);
    await page.waitForFunction(() => !app._mcBusy);
  };
  const resize = async width => {
    await page.setViewportSize({width, height:720});
    await page.waitForFunction(wide => app._docked === wide, width >= 1000);
  };
  const open = async () => {
    await page.click('#btn-analysis-menu');
    await page.click('#btn-batch');
    await page.waitForSelector('#mc-modal');
  };
  await page.evaluate(() => {
    app._clearAll();
    app.diagram.loadJSON(dslParse('economy v1\nparam rate = 2\nsource S @ 100,100\npool Gold @ 300,100\nS -> Gold : (rate + randomInt(0,3))'));
    app.engine.reset();
    app.renderer.render();
  });
  await tab('batch');
  await page.fill('#mc-runs','24');
  await page.fill('#mc-steps','5');
  await page.fill('#mc-seed','pane');
  await run('#mc-run');
  await page.locator('#mc-outcomes tbody tr:first-child button').first().click();
  const batch = await page.evaluateHandle(() => app._mcLast);
  const mark = await page.evaluateHandle(() => document.querySelector('.mc-pick'));
  assert.ok(await mark.evaluate(m => !!m));
  await tab('sweep');
  await page.fill('#mc-sweep-from','1');
  await page.fill('#mc-sweep-to','3');
  await page.fill('#mc-sweep-count','2');
  await run('#mc-sweep-run');
  const sweep = await page.evaluateHandle(() => app._sweepLast);
  const unchanged = async () => {
    assert.ok(await sweep.evaluate(r => !!r && r === app._sweepLast && app._pane === 'sweep'));
    assert.ok(await page.isVisible('#mc-export-sweep'));
  };
  await unchanged();
  await page.focus('#mc-sweep-run');
  await resize(999);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-analysis-menu');
  await open();
  // Hold one asynchronous batch at its first yield so cancelling is deterministic.
  const pauseBatch = () => page.evaluate(() => {
    const run = app.engine.runMonteCarloAsync;
    app.engine.runMonteCarloAsync = async function(runs,steps,opts) {
      this.runMonteCarloAsync = run;
      await new Promise(resolve => document.getElementById('mc-cancel').addEventListener('click',resolve,{once:true}));
      if (!opts.shouldCancel()) throw new Error('Cancel did not reach the running batch');
      return null;
    };
  });
  await pauseBatch();
  await page.click('#mc-run');
  await run('#mc-cancel');
  await unchanged();
  await page.focus('#mc-results');
  await resize(1000);
  assert.equal(await page.evaluate(() => document.activeElement.id),'mc-results');
  await unchanged();

  // Widen during a run: cancel restores the dock's own result, not a Sweep
  // attached to the Batch tab. Its cohort must still respond.
  await resize(999);
  await open();
  await pauseBatch();
  await page.click('#mc-run');
  await page.focus('#mc-cancel');
  await resize(1000);
  assert.equal(await page.evaluate(() => document.activeElement.id),'mc-cancel');
  await run('#mc-cancel');
  assert.ok(await batch.evaluate(r => r === app._mcLast && app._pane === 'batch'));
  assert.ok(await mark.evaluate(m => m.isConnected));
  await page.click('.mc-pick button');
  assert.equal(await page.locator('.mc-pick').count(),0);
  await resize(999);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-analysis-menu');
  await open();
  await run('#mc-sens-run');
  assert.ok(await page.isVisible('#mc-export-sens'));
  await resize(1000);
  assert.equal(await page.evaluate(() => app._tab),'sensitivity');
  await tab('sweep');
  await unchanged();
  await tab('batch');
  assert.ok(await batch.evaluate(r => r === app._mcLast));
  for (const h of [batch,mark,sweep]) await h.dispose();
};
