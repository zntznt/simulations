'use strict';

module.exports = async function checkShares(page, assert) {
  const model = `economy v1
pool Supply @ 100,200 = 3
pool Left @ 400,100 pull=all
pool Right @ 400,300 pull=all
Supply -> Left : 2
Supply -> Right : 2`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'shares.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Supply'}).waitFor();
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '2');
  await page.fill('#mc-seed', 'shares');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', {exact:true}).waitFor();
  const step = async t => {
    await page.fill('#run-step', String(t));
    await page.locator('#run-step').press('Tab');
  };
  const why = () => page.innerText('#run-why-text');
  await step(1);
  await page.selectOption('#run-wire', {label:'Supply → Right'});
  assert.match(await why(), /Supply · rejected share 1\/2/);
  await step(2);
  assert.match(await why(), /Stock 1\/2/);
  assert.doesNotMatch(await why(), /rejected share/);
  await step(1);
  await page.selectOption('#run-wire', {label:'Supply → Left'});
  assert.match(await why(), /Sent 2\/2/);
};
