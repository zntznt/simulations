'use strict';

module.exports = async function checkPoolActivity(page, assert) {
  const model = `economy v1
type Red = #ff0000
type Blue = #0000ff
source A @ 120,120 color=Red
source B @ 120,300 color=Blue
pool Wallet @ 360,200 = 1 of Red
drain Spend @ 580,200
A -> Wallet : (step == 1 ? 1 : 0)
B -> Wallet : (step == 3 ? 1 : 0)
Wallet -> Spend : (step == 2 ? 0 : 1)`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'wallet.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Wallet'}).click();
  const box = page.locator('#pool-activity');
  assert.equal(await box.textContent(), '');
  for (const [i, type] of ['Red', '', 'Blue'].entries()) {
    await page.click('#btn-step');
    assert.equal(await page.innerText('#props-hero-value'), '1');
    const text = await box.innerText();
    assert.ok(text.includes('Step ' + (i + 1) + ' · Net 0'));
    assert.ok(text.includes(type ? 'Received 1 · Sent 1' : 'Received 0 · Sent 0'));
    assert.deepEqual(await box.locator('.type-name').allTextContents(), type ? [type] : []);
  }
  await page.evaluate(() => app._scrubTo(1));
  assert.equal(await box.locator('.type-name').innerText(), 'Red');
  assert.doesNotMatch(await page.innerText('#node-holdings'), /Blue/);
  await page.evaluate(() => app._exitScrub());
  assert.equal(await box.locator('.type-name').innerText(), 'Blue');
  await page.click('#btn-step');
  assert.match(await box.innerText(), /Step 4 · Net -1[\s\S]*Received 0 · Sent 1/);
  await page.click('#btn-reset');
  assert.equal(await box.textContent(), '');
};
