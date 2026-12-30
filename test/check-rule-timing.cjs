'use strict';

module.exports = async function checkRuleTiming(page, assert) {
  const model = `economy v1
player enabled rules=[{"nodeId":"n1","mode":"condition","condVar":"Stock","condOp":"<=","condValue":13}]
source Restock @ 100,160 interactive
delay Transit @ 230,160 delay=3 cap=5
pool Shelf @ 360,160 = 15 cap=15
drain Sales @ 620,160
register Stock @ 360,350 = "Shelf_value"
Restock -> Transit : 5
Transit -> Shelf : 5
Shelf -> Sales : 1`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'rule.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  const count = name => page.locator('#canvas .node').filter({ hasText: name }).locator('.n-count').textContent();
  await page.locator('#canvas .node').filter({ hasText: 'Restock' }).waitFor();
  await page.click('[data-feature=player]');
  const decision = page.locator('#props-content [data-decision]');
  for (const [before, after, moved] of [[15,14,null],[14,13,null],[13,12,5],[12,11,0],[11,10,0],[10,14,0]]) {
    await page.click('#btn-step');
    assert.equal(await count('Shelf'), String(after));
    const reading = await decision.innerText();
    assert.ok(reading.includes('Stock = ' + before + ' before transfers'), reading);
    if (moved == null) assert.match(reading, /Skipped/);
    else assert.ok(reading.includes('Attempted. Wire → Transit: ' + moved + ' this step.'), reading);
  }
  assert.equal(await count('Transit'), '0');
  const range = page.locator('#tl-range');
  if (!await range.isVisible()) await page.click('[data-tab=timeline]');
  await range.press('ArrowLeft');
  assert.equal(await decision.textContent(), '');
  await page.click('#tl-live');
  assert.match(await decision.innerText(), /Step 6: Stock = 10/);
  await page.click('#btn-reset');
  assert.equal(await decision.textContent(), '');
};
