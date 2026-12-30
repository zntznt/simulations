'use strict';

module.exports = async function checkDelaySplit(page, assert) {
  const model = `economy v1
source Restock @ 100,160 interactive
delay Transit @ 230,160 delay=3 cap=5
pool Shelf @ 360,160 = 15 cap=15
drain Sales @ 620,160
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
  await check(2, '2 held');
  await order();
  assert.match(await page.innerText('#action-receipt'), /3\/5 → Transit/);
  await check(5, '2 held · 3 not due');
  await transit.click();
  assert.deepEqual(await page.locator('.delay-batch-release').allTextContents(), ['waiting for room', 'due step 6']);
  for (const [n, caption] of [[4, '1 held · 3 not due'], [3, ''], [2, '2 held'], [1, '1 held'], [0, '']]) {
    await page.click('#btn-step');
    await check(n, caption);
    assert.equal(await node('Shelf').locator('.n-count').textContent(), '15');
  }
  const range = page.locator('#tl-range');
  if (!await range.isVisible()) await page.click('[data-tab=timeline]');
  await range.press('Home');
  for (let i = 0; i < 4; i++) await range.press('ArrowRight');
  await check(4, '');
  assert.match(await page.innerText('#delay-batches'), /Replay · Step 4 · 4 in flight · Batch details not recorded/);
  await page.click('#tl-live');
  await check(0, '');
  assert.equal(await page.innerText('#delay-batches'), 'Nothing in flight.');
};
