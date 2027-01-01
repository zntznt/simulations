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
  await page.click('#run-close');
  await checkArrivals(page, assert);
};

// Which ordinary triggers reached a wire's mover, and what each found there.
async function checkArrivals(page, assert) {
  const model = `economy v1
param variant = 7
source A @ 100,100
pool First @ 300,100
source B @ 100,200
pool Second @ 300,200
source Late @ 100,300
pool Third @ 300,300
A -> First : 1
B -> Second : 1
Late -> Third : 1
source T @ 500,100 passive
pool Out @ 700,100
T -> Out : 1
A ~> T trigger triggerEvery=2
B ~> T trigger triggerEvery=3
Late ~> T trigger triggerEvery=9
pool Lock @ 500,200
source Held @ 500,300 passive
pool Kept @ 700,300
Held -> Kept : 1
Lock ~> Held act=">= 1"
A ~> Held trigger triggerEvery=2
source Left @ 500,400 passive
source Right @ 500,500 passive
pool Jar @ 700,400 cap=1
Left -> Jar : 1
Right -> Jar : 1
A ~> Left trigger
A ~> Right trigger
pool Empty @ 100,600
pool Sink @ 300,600
Empty -> Sink : 1
source Spare @ 500,600 passive
pool Box @ 700,600
Spare -> Box : 1
Empty ~> Spare reverseTrigger
pool Well @ 100,700 = 9
pool Bucket @ 300,700 passive pull
Well -> Bucket : 1
A ~> Bucket trigger
B ~> Well trigger`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'arrivals.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  const loaded = () => app.diagram.params.variant === 7;
  // Replacing a diagram may ask first.
  await page.waitForFunction(() => app.diagram.params.variant === 7
    || document.getElementById('guard-confirm')?.getClientRects().length > 0);
  if (!await page.evaluate(loaded)) await page.click('#guard-confirm');
  await page.waitForFunction(loaded);
  if (await page.isHidden('#mc-runs')) await page.click('[data-tab=batch]');
  await page.fill('#mc-runs', '2');
  await page.fill('#mc-steps', '6');
  await page.fill('#mc-seed', 'arrivals');
  await page.click('#mc-run');
  await page.click('#mc-open-run');
  await page.getByText('Matches the batch', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => app._runView.run.diagram.params.variant), 7);
  const read = async (label, step) => {
    await page.selectOption('#run-wire', { label });
    await page.fill('#run-step', String(step));
    await page.locator('#run-step').press('Tab');
    return page.innerText('#run-why-text');
  };

  // Back and forth: the same step always names the same arrivals, and only its own.
  const both = 'Trigger arrivals at T before transfers: A (Fired), B (Already fired)';
  const only = who => 'Trigger arrivals at T before transfers: ' + who + ' (Fired)';
  for (const [step, line] of [[6, both], [2, only('A')], [3, only('B')], [6, both], [4, only('A')]]) {
    const text = await read('T → Out', step);
    assert.match(text, /Sent 1\/1/);
    assert.ok(text.endsWith(line), 'step ' + step + ': ' + text);
  }
  for (const step of [5, 1]) {
    assert.equal(await read('T → Out', step), 'Waits for a trigger', 'nothing arrives at ' + step);
  }
  assert.equal(await read('T → Out', 0), 'Nothing moves before step 1');

  const blocked = await read('Held → Kept', 2);
  assert.match(blocked, /Held is off[\s\S]*A \(Blocked\)/);
  assert.doesNotMatch(blocked, /Sent/);
  assert.doesNotMatch(await read('Held → Kept', 1), /arrivals/);

  // Both act on the one free place. Firing is not a transfer.
  const pair = [await read('Left → Jar', 1), await read('Right → Jar', 1)];
  assert.ok(pair.every(text => text.includes('A (Fired)')), pair.join(' / '));
  assert.equal(pair.filter(text => /Sent 1\/1/.test(text)).length, 1, pair.join(' / '));
  assert.match(await read('Left → Jar', 2), /Room 0\/1[\s\S]*A \(No action\)/);

  assert.match(await read('Spare → Box', 1), /Sent 1\/1[\s\S]*Empty on failure \(Fired\)/);
  const pulled = await read('Well → Bucket', 1);
  assert.match(pulled, /arrivals at Bucket before transfers: A \(Fired\)/);
  assert.doesNotMatch(pulled, /at Well|B \(/);

  // Recording changes nothing that is kept, and nothing is recorded unasked.
  const kept = await page.evaluate(() => {
    const play = why => {
      const d = Diagram.analysisCopy(app.diagram.toJSON());
      d.seed = 'arrivals#0';
      const e = new SimEngine(d);
      if (why) e.why = new Map();
      e.reset();
      while (e.step < 6) e.doStep();
      return e;
    };
    const quiet = play(false), told = play(true), state = told.captureState();
    const out = { same: JSON.stringify(quiet.captureState()) === JSON.stringify(state),
      quiet: quiet.arrivals.size, told: told.arrivals.size > 0 };
    told.restoreState(state);
    out.restored = told.arrivals.size;
    told.doStep();
    out.stepped = told.arrivals.size > 0;
    told.reset();
    return { ...out, reset: told.arrivals.size };
  });
  assert.deepEqual(kept, { same: true, quiet: 0, told: true, restored: 0, stepped: true, reset: 0 });

  // A continuation from a checkpoint names them on both sides.
  await read('T → Out', 1);
  await page.click('#run-try');
  await page.getByLabel('Trial variant', { exact: true }).fill('8');
  await page.waitForSelector('#run-keep:enabled');
  await page.locator('#run-scan').press('End');
  const sides = await page.locator('#run-evidence span').allTextContents();
  assert.equal(sides.length, 2);
  assert.ok(sides.every(text => text.includes(both)), sides.join(' / '));
  await page.click('#run-close');
}
