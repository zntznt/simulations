const { timingPair } = require('./check-linked.cjs');

module.exports = async function checkTiming(page, assert) {
  const { before, ready, field, turn, dia, steps } = await timingPair(page, assert);
  const at = () => page.evaluate(() => app._comparisonView.session.current.map(x => x.at));
  const trace = (i, name) => field(i, name).locator('..');
  for (const i of [0,1]) await field(i,'step').press('Shift+ArrowRight');
  assert.deepEqual(await at(), [7,5], 'both split once and never return');
  assert.equal(await trace(0,'tried').evaluate(el => el.tagName), 'BUTTON');
  const marks = await page.evaluate(() => [
    [0,1,1,0,10], [1,1], [9], [0,NaN,3,4], [4,undefined,0,0],
  ].map(a => [...traceChanges(Object.freeze(a))]));
  assert.deepEqual(marks, [[1,3,4],[],[],[3],[]]);
  assert.deepEqual(await page.evaluate(() => [
    traceInterval([1,0,NaN,0,2],4).label, traceInterval([1,1],3).label,
    traceInterval([1,NaN],1).label, traceInterval([0,0,0],1).label,
    traceInterval(Array.from({ length: 1001 }, (_,i) => i%2),999),
  ]), ['4 · Gap unknown','3 · Ended','1 · No reading','1 · No changes',
    { prev:998, next:1000, label:'999 · +1 since 998' }]);
  await dia('link').click();
  const height = (await field(0,'plot').boundingBox()).height;
  await page.evaluate(() => {
    window.originalRun = traceRun;
    traceRun = () => { throw Error('Timing reran a simulation'); };
  });
  await trace(0,'tried').click();
  await trace(1,'tried').press('Enter');
  assert.deepEqual(await at(), [7,5]);
  assert.equal((await field(0,'plot').boundingBox()).height,height);
  for (const i of [0,1]) await field(i,'next-change').click();
  assert.deepEqual(await at(),[10,8]);
  for (const i of [0,1]) await field(i,'next-change').press('Enter');
  assert.deepEqual(await at(),[11,13]);
  assert.match(await field(0,'since').textContent(), /11 · \+1 since 10/);
  assert.match(await field(1,'since').textContent(), /13 · \+5 since 8/);
  await field(1,'next-change').click();
  assert.deepEqual(await at(),[11,18]);
  await dia('hold').focus();
  await page.keyboard.down('Space');
  assert.ok(await field(0,'hop').isHidden());
  await page.keyboard.up('Space');
  assert.equal(await field(1,'since').textContent(),'18 · +5 since 13');
  await field(0,'return-step').click();
  assert.deepEqual(await at(),[7,18]);
  await field(1,'prev-change').press('Escape');
  assert.deepEqual(await at(),[7,5]);
  await trace(1,'model').click();
  assert.equal(await field(1,'prev-change').getAttribute('aria-disabled'),'true');
  await field(1,'next-change').click();
  await field(1,'next-change').click();
  assert.deepEqual(await at(),[7,10]);
  await dia('keep').click();
  await steps(7,11);
  assert.match(await field(1,'since').textContent(), /10.*13/);
  await page.locator('[data-pair]').first().click();
  assert.deepEqual(await at(),[7,10]);
  assert.ok(await field(1,'hop').isHidden());
  await dia('undo').click();
  assert.deepEqual(await at(),[7,11]);
  await page.evaluate(() => { traceRun = window.originalRun; delete window.originalRun; });
  await page.setViewportSize({width:390,height:844});
  await trace(1,'model').click();
  await field(1,'next-change').click();
  assert.deepEqual(await at(),[7,13]);
  assert.ok(await field(1,'hop').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await steps(7,50);
  assert.equal(await field(1,'next-change').getAttribute('aria-disabled'),'true');
  await field(1,'next-change').press('Enter');
  assert.deepEqual(await at(),[7,50]);
  await turn(1,'4');
  await ready();
  assert.ok(await field(1,'hop').isHidden());
  assert.equal(await page.evaluate(() => JSON.stringify(app.diagram.toJSON())),before);
};
