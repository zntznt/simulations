'use strict';
const { timingPair } = require('./check-linked.cjs');
module.exports = async function checkSecondWire(page, assert) {
  const { field, side, ready, dia, turn, steps } = await timingPair(page, assert);
  const scanned = () => page.waitForFunction(() => {
    const scan = app._comparisonView.overlay?.scan;
    if (scan?.failed) throw Error('Overlay scan failed');
    return !!scan?.rows;
  });
  const overlayFirst = async () => {
    await page.locator('[data-pair="1"]').locator('..').locator('[data-overlay]').click();
    await scanned();
    assert.equal(await page.evaluate(() => app._comparisonView.overlay.side), 0);
  };
  await turn(0, '4');
  await dia('keep').click();
  await side(0).locator('[data-pick=setting]').click();
  await field(0, 'find').fill('Consumes');
  await field(0, 'choices').locator('button').first().click();
  await ready();
  await turn(0, '4');
  await dia('keep').click();
  await overlayFirst();
  const jump = field(0,'wire-jump'), next = field(0,'wire-next');
  for (const width of [1280,390]) {
    await page.setViewportSize({width, height:width === 390 ? 844 : 720});
    await steps(11,5);
    const act = button => width === 390 ? button.click() : button.press('Enter');
    if (width === 1280) await act(next);
    assert.match(await field(0,'movement').innerText(), /Shipping → Market/);
    assert.equal(await jump.innerText(), 'First split 9');
    await act(jump);
    assert.equal(await field(0,'step').inputValue(), '9');
    assert.equal(await jump.innerText(), 'Back to 11');
    await act(jump);
    assert.equal(await field(0,'step').inputValue(), '11');
    assert.equal(await field(1,'step').inputValue(), '5');
    assert.match(await field(0,'movement').innerText(), /Shipping → Market/);
    if (width === 1280) assert.ok(await jump.evaluate(b => document.activeElement === b));
  }
};
