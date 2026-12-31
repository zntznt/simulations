'use strict';

module.exports = async function checkAction(page, assert) {
  const shop = require('node:fs').readFileSync(require.resolve('../docs/restock.econ'), 'utf8');
  const manual = shop.replace(/^player .*$/m, '');
  const delayed = manual.replace('Restock -> Shelf : (delivery)',
    'delay Transit @ 230,160 delay=3 cap=5\nRestock -> Transit : (delivery)\nTransit -> Shelf : 5');
  const receipt = page.locator('#action-receipt');
  const node = name => page.locator('#canvas .node').filter({ hasText: name });
  const shelf = () => node('Shelf').locator('.n-count').textContent();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const model of [manual, delayed]) {
    await page.click('#btn-file-menu');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
    await chooser.setFiles({ name: 'shop.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
    if (model === delayed) {
      await page.click('#guard-confirm');
      await node('Transit').waitFor();
    }
    await node('Restock').waitFor();
    await page.locator('#sim-speed').press('Home');
    await page.click('#btn-run');
    await node('Restock').click();
    assert.ok(await receipt.isVisible());
    assert.doesNotMatch(await receipt.innerText(), /Wire chance/);
    assert.match(await receipt.innerText(), model === manual ? /5\/5 → Shelf/ : /5\/5 → Transit · in transit/);
    assert.equal(await shelf(), model === manual ? '12' : '7');
    await page.focus('#canvas');
    await page.keyboard.press('Enter');
    assert.match(await receipt.innerText(), model === manual ? /3\/5 → Shelf · limited room/ : /0\/5 → Transit · no room/);
    await node('Restock').click();
    assert.match(await receipt.innerText(), /Step 0 · Click 3 · 0\/5 → .* · no room/);
    await page.click('#btn-run');
    assert.equal(await shelf(), model === manual ? '15' : '7');
    if (model === delayed) {
      for (const count of ['5', '3', '6']) {
        await page.click('#btn-step');
        assert.equal(await shelf(), count);
      }
    }
    await page.click('#btn-reset');
    assert.equal(await receipt.textContent(), '');
  }

  // A Player click and a manual click both bypass the wire probability.
  const risk = `economy v1
player enabled rules=[{"nodeId":"n1","mode":"interval","every":1}]
source Risk @ 120,160 interactive
pool Coins @ 380,160 = 0
Risk -> Coins : 8 chance=50`;
  await page.click('#btn-file-menu');
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await pick.setFiles({ name: 'risk.econ', mimeType: 'text/plain', buffer: Buffer.from(risk) });
  await page.click('#guard-confirm');
  await node('Risk').waitFor();
  await page.click('#btn-run');
  await node('Risk').click();
  assert.match(await receipt.innerText(), /8\/8 → Coins · Wire chance 50% skipped/);
  await page.click('#btn-reset');
  await page.click('[data-feature=player]');
  await page.click('#btn-step');
  assert.match(await page.innerText('[data-decision="0"]'), /Wire → Coins: 8 this step.*Wire chance 50% skipped/);
};
