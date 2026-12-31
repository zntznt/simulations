'use strict';

module.exports = async function checkNetSignal(page, assert) {
  const model = `economy v1
pool Wallet @ 280,100 = 4
source Earn @ 100,100
drain Spend @ 520,100
source Mark @ 280,340
pool Count @ 520,340 = 0
Earn -> Wallet : (step == 1 or step == 2 ? 1 : 0)
Wallet -> Spend : (step == 1 or step == 3 ? 1 : 0)
Wallet ~> Mark act="> 0"
Mark -> Count : 1`;
  await page.click('#btn-file-menu');
  const [pick] = await Promise.all([page.waitForEvent('filechooser'),page.click('#btn-load')]);
  await pick.setFiles({name:'net.econ',mimeType:'text/plain',buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Wallet'}).waitFor();
  await page.evaluate(() => app.editor._select([...app.diagram.connections.values()].find(c => c.activator).id, 'conn'));
  await page.getByRole('radio',{name:'Net change'}).click();
  const status = page.locator('#act-status');
  for (const [name, totals] of [['Loss','0001'],['Gain','0011'],['Changed','0012']]) {
    const preset = page.getByRole('button',{name,exact:true});
    await preset.click();
    assert.equal(await preset.getAttribute('aria-pressed'),'true');
    assert.match(await status.innerText(), /net change 0 · Blocking/);
    for (const total of totals) {
      await page.click('#btn-step');
      assert.equal(await page.locator('#canvas .node').filter({hasText:'Count'}).locator('.n-count').textContent(),total);
    }
    await page.evaluate(()=>app._scrubTo(3));
    assert.ok((await status.innerText()).includes('Replay 3 · Wallet net change -1 · ' + (name === 'Gain' ? 'Blocking' : 'Allowing')));
    await page.evaluate(()=>app._exitScrub());
    await page.click('#btn-reset');
  }
};
