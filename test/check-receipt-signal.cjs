'use strict';

module.exports = async function checkReceiptSignal(page, assert) {
  const model = `economy v1
type Red = #ff0000
type Blue = #0000ff
source First @ 100,100 color=Red
source Second @ 100,300 color=Blue
delay Lane @ 260,190 delay=1
pool Wallet @ 430,190 = 1 of Red
drain Spend @ 610,190
source Reward @ 430,390
pool Points @ 610,390 = 0
source Bell @ 800,150 passive
pool Rings @ 970,150 = 0
pool BalanceChange @ 820,390 = 0
Bell -> Rings : 1
Wallet ~> Bell trigger
Wallet ~> BalanceChange mod="delta 1"
First -> Lane : (step == 1 ? 1 : 0)
Second -> Lane : (step == 2 ? 1 : 0)
Lane -> Wallet : 1
Wallet -> Spend : (step == 2 or step == 3 ? 1 : 0)
Reward -> Points : 1
Wallet ~> Reward act="> 0"`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'signal.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  await page.locator('#canvas .node').filter({hasText:'Wallet'}).waitFor();
  await page.evaluate(() => app.editor._select([...app.diagram.connections.values()].find(c => c.activator).id, 'conn'));
  const radio = name => page.getByRole('radio', {name, exact:true});
  assert.equal(await radio('Stock').getAttribute('aria-checked'), 'true');
  await radio('Received').click();
  await radio('Red').click();
  const status = page.locator('#act-status');
  const stock = name => page.locator('#canvas .node').filter({hasText:name}).locator('.n-count').textContent();
  assert.match(await status.innerText(), /Wallet received Red 0 · Blocking/);
  for (const [step,received,points] of [[1,0,0],[2,1,0],[3,0,1],[4,0,1]]) {
    await page.click('#btn-step');
    assert.equal(await stock('Wallet'), '1');
    assert.equal(await stock('Points'), String(points));
    assert.equal(await stock('Rings'), String(Math.min(2, step - 1)));
    assert.equal(await stock('BalanceChange'), '0');
    assert.equal(await status.innerText(), 'Step ' + step + ' · Wallet received Red ' + received + ' · ' + (received ? 'Allowing' : 'Blocking'));
  }
  await page.evaluate(() => app._scrubTo(2));
  assert.match(await status.innerText(), /Replay 2 · Wallet received Red 1 · Allowing/);
  await page.evaluate(() => app._scrubTo(3));
  assert.match(await status.innerText(), /Replay 3 · Wallet received Red 0 · Blocking/);
  await page.evaluate(() => app._exitScrub());
  await page.click('#btn-reset');
  await radio('Blue').click();
  for (let i = 1; i <= 4; i++) {
    await page.click('#btn-step');
    assert.equal(await stock('Points'), i === 4 ? '1' : '0');
  }
};
