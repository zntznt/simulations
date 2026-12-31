'use strict';

module.exports = async function checkReplayDecision(page, assert) {
  const model = `economy v1
param enabled = 1
player enabled rules=[{"nodeId":"n1","mode":"condition","condVar":"Lamp","condOp":"==","condValue":1},{"nodeId":"n3","mode":"goal","goalId":"n4","target":1,"chance":100}]
source Press @ 120,160 interactive
pool Button @ 380,160 cap=1
source Fill @ 120,300 interactive
pool Stock @ 380,300 cap=1
register Lamp @ 600,160 = "enabled * (step % 2)"
Press -> Button : 1 chance=0
Fill -> Stock : 1
source Win @ 120,440 passive
pool Coins @ 380,440 = 0
Fill ~> Win trigger
Win -> Coins : 8 chance=50
source Regular @ 120,580
Regular -> Coins : 8 chance=0`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'lamp.econ',mimeType:'text/plain',buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Lamp'}).waitFor();
  await page.click('[data-tab=batch]');
  await page.fill('#mc-runs','2');
  await page.fill('#mc-steps','4');
  await page.fill('#mc-seed','decision');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch',{exact:true}).waitFor();
  const wire = label => page.selectOption('#run-wire',{label});
  const why = () => page.innerText('#run-why-text');
  const step = async t => {
    await page.fill('#run-step', String(t));
    await page.locator('#run-step').press('Tab');
  };
  await wire('Press → Button');
  assert.match(await why(), /Player attempted: Lamp = 1 before transfers/);
  assert.doesNotMatch(await why(), /Sent 1\/1/);
  await step(2);
  assert.match(await why(), /Sent 1\/1[\s\S]*Player attempted: Lamp = 1 before transfers/);
  assert.match(await why(), /Wire chance 0% skipped/);
  assert.match(await page.getAttribute('#run-canvas','aria-label'), /Lamp 0/);
  await step(1);
  assert.match(await why(), /Player waits[\s\S]*Lamp = 0 before transfers/);
  assert.doesNotMatch(await why(), /Wire chance/);
  await wire('Fill → Stock');
  assert.match(await why(), /Sent 1\/1[\s\S]*Stock = 0 before transfers/);
  await wire('Win → Coins');
  assert.match(await why(), /Sent 8\/8[\s\S]*Wire chance 50% skipped/);
  await wire('Regular → Coins');
  assert.doesNotMatch(await why(), /Wire chance .* skipped/);
  await wire('Fill → Stock');
  await step(2);
  assert.match(await why(), /goal reached[\s\S]*Stock = 1 before transfers/);
  await step(0);
  assert.equal(await why(), 'Nothing moves before step 1');
  await step(4);
  await wire('Press → Button');
  assert.match(await why(), /Player attempted: Lamp = 1 before transfers/);

  // The button is already full. One side tries again, the other skips.
  await step(1);
  await page.click('#run-try');
  await page.getByLabel('Trial enabled', { exact: true }).fill('0');
  const jump = page.locator('#run-attempt');
  await jump.waitFor();
  assert.equal(await jump.innerText(), 'First attempt difference · 4');
  await page.locator('#run-scan').press('Home');
  await jump.press('Enter');
  assert.equal(await page.inputValue('#run-scan'), '4');
  assert.equal(await page.inputValue('#run-step'), '1');
  assert.match(await page.innerText('#run-evidence'), /Original .*Player attempted[\s\S]*Trial .*Player waits/);
  assert.match(await page.locator('#run-readings > div').filter({ hasText: 'Press → Button' }).innerText(), /0 → 0/);
  await wire('Fill → Stock');
  await page.waitForSelector('#run-keep:enabled');
  assert.ok(await jump.isHidden());
  await wire('Press → Button');
  await jump.waitFor();
  await page.getByLabel('Trial enabled', { exact: true }).fill('1');
  assert.ok(await jump.isHidden());
};
