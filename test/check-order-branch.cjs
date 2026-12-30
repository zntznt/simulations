'use strict';

module.exports = async function checkOrderBranch(page, assert) {
  const model = `economy v1
source Restock @ 100,160 interactive
delay Transit @ 230,160 delay=3 cap=5
pool Shelf @ 360,160 = 15 cap=15
drain Sales @ 620,160
register EmptySteps @ 360,350 = "prev(EmptySteps, 0) + (Shelf_value == 0 ? 1 : 0)"
Restock -> Transit : 5
Transit -> Shelf : 5
Shelf -> Sales : 1`;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({ name: 'partial.econ', mimeType: 'text/plain', buffer: Buffer.from(model) });
  const node = name => page.locator('#canvas .node').filter({ hasText: name });
  const transit = node('Transit');
  const check = async (count, caption) => {
    assert.equal(await transit.locator('.n-count').textContent(), String(count));
    assert.equal(await transit.locator('.n-caption').textContent(), caption);
  };
  const order = async () => {
    await page.click('#btn-run');
    await node('Restock').click();
    await page.click('#btn-run');
  };
  await transit.waitFor();
  await page.locator('#sim-speed').press('Home');
  await order();
  for (let i = 0; i < 3; i++) await page.click('#btn-step');
  const branches = async () => {
    if (!await page.isVisible('[data-focus-key=checkpoint]')) await page.click('[data-feature=branches]');
  };
  const fork = async () => {
    await branches();
    await page.getByRole('button', { name: 'Fork from Checkpoint 1' }).click();
    assert.equal(await page.textContent('#action-receipt'), '');
    await check(2, '2 held');
  };
  const advance = async n => {
    for (let i = 0; i < n; i++) await page.click('#btn-step');
  };
  await branches();
  await page.click('[data-focus-key=checkpoint]');
  await order();
  await advance(7);
  await fork();
  await advance(2);
  await order();
  assert.match(await page.innerText('#action-receipt'), /5\/5 → Transit/);
  await advance(5);
  await branches();
  const diff = () => page.innerText('#branch-diff');
  assert.match(await diff(), /Live vs .*step 10:.*Shelf \+2/s);
  const range = page.locator('#tl-range');
  await range.press('ArrowLeft');
  await range.press('ArrowLeft');
  assert.match(await diff(), /Replay vs .*step 8:.*Transit \+2/s);
  assert.doesNotMatch(await diff(), /Shelf/);
  await range.press('ArrowLeft');
  assert.match(await diff(), /Replay vs .*step 7:.*Shelf -2/s);
  await range.press('Home');
  await range.press('ArrowRight');
  assert.match(await diff(), /Replay vs .*step 1: [1-9]\d* shared node values match/);
  await page.click('#tl-live');
  assert.match(await diff(), /Live vs .*step 10:.*Shelf \+2/s);
  // A later replay sample has no counterpart in the first run.
  await advance(2);
  await range.press('ArrowLeft');
  assert.match(await diff(), /No reading .*step 11/);
  await fork();
  await order();
  await check(5, '2 held · 3 not due');
  await advance(7);
  assert.equal(await node('Shelf').locator('.n-count').textContent(), '13');
};
