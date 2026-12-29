const { timingPair } = require('./check-linked.cjs');

module.exports = async function checkEvidence(page, assert) {
  const { field, side, ready, dia, turn, steps } = await timingPair(page, assert);
  const saved = page.locator('[data-pair]');
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]));
  const original = await live();
  await steps(0,5);
  await dia('keep').click();
  const height = await page.locator('.dia-head').evaluate(el => el.clientHeight);
  await side(0).locator('[data-pick=listener]').click();
  await field(0,'find').fill('Ore');
  await field(0,'choices').locator('button').first().click();
  await ready();
  await dia('keep').click();
  await turn(0,'3');
  await dia('keep').click();
  const readings = await saved.allInnerTexts();
  assert.equal(new Set(readings.map(s => s.replace(/^#\d+ /,''))).size, 3, 'same cursor, distinct histories');
  assert.match(readings[0], /0→0 @0\s*Split 7/);
  assert.match(readings[1], /0→0 @0\s*Match to 50/);
  assert.match(readings[2], /0→0 @0\s*Reset/);
  assert.match(await saved.first().getAttribute('aria-label'), /Shipping.*3 → 6.*Market.*step 0.*split.*7/i);
  assert.equal(await page.locator('.dia-head').evaluate(el => el.clientHeight), height);
  for (let i=0; i<3; i++) {
    await saved.nth(i).press('Enter');
    assert.equal(await field(0,'value').inputValue(), i === 2 ? '3' : '6');
    assert.equal(await field(0,'listener-label').innerText(), i === 0 ? 'Market' : 'Ore');
  }
  await dia('undo').click();
  assert.equal(await field(0,'value').inputValue(), '6');
  await page.setViewportSize({width:390,height:844});
  await saved.first().click();
  assert.equal(await field(0,'listener-label').innerText(),'Market');
  assert.deepEqual(await saved.allInnerTexts(), readings);
  assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth+1));
  const cues = await page.evaluate(() => {
    const [side] = app._comparisonView.session.current;
    const cue = (trial, at = 0, first = null) => ComparisonView.keptReading({
      ...side, baseline: [0,1,2], steps: 2, trial, at, first
    }).cue;
    return [cue([]), cue([0,1]), cue([0,1],2), cue([0,NaN,2]), cue([0,,2]), cue([0,2,2],2,1), cue([0,2,2],1,1)];
  });
  assert.deepEqual(cues,['No samples','Partial to 1','Through 1','Incomplete','Incomplete','Split 1','']);
  // A long source name may truncate, never the evidence inside the scrollable strip.
  await saved.first().locator('b').evaluate(el => { el.textContent = 'Long name '.repeat(20); });
  assert.ok(await saved.first().evaluate(el => {
    const chip = el.getBoundingClientRect(), cue = el.querySelector('small').getBoundingClientRect();
    return cue.width > 0 && cue.left >= chip.left && cue.right <= chip.right;
  }));
  assert.equal(await live(),original);
};
