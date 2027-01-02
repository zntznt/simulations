'use strict';

// A zero slope can hide two higher means. A zero mean change can hide
// opposing pairs. And a zero interaction at the corners misses the center.
module.exports = async function checkAnalysisEffects(page, assert) {
  const model = `economy v1
param rate = 10
param other = 0
register Tiny @ 80,100 = "10000 + rate"
register Flat @ 280,100 = "10000"
register Valley @ 480,100 = "10 + (rate - 10)^2"
register Zero @ 680,100 = "rate - 10"
register Draw @ 80,250 = "randomInt(0,8)"
register Opposed @ 280,250 = "rate == 0 ? (Draw < 4 ? 1 : 0) : (Draw < 4 ? 0 : 1)"
register Peak @ 480,250 = "rate*(2-rate)*other*(2-other)"`;
  await page.click('#btn-file-menu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-load')]);
  await chooser.setFiles({name:'effects.econ', mimeType:'text/plain', buffer:Buffer.from(model)});
  await page.locator('#canvas .node').filter({hasText:'Valley'}).first().waitFor();
  const fill = async fields => {
    for (const [k,v] of Object.entries(fields)) await page.fill('#mc-' + k, String(v));
  };
  const batch = {runs:8, steps:1, seed:'case207'};
  await page.click('[data-tab="sensitivity"]');
  await fill({...batch, 'sens-pct':10});
  await page.click('#mc-sens-run');
  const read = name => page.locator('.sens-table tr').filter({hasText:name}).locator('.sens-read');
  await read('Tiny').waitFor();
  assert.ok(Number(await read('Tiny').textContent()) > 0);
  assert.match(await page.innerText('.sens-unaffected'), /Flat/);
  assert.doesNotMatch(await page.innerText('.sens-unaffected'), /Tiny|Valley|Zero/);
  assert.match(await read('Valley').textContent(), /both higher/);
  await fill({'sens-pct':20}); // Inspect the completed test, not the next test.
  await read('Valley').press('Enter');
  const result = page.locator('.sens-reading');
  assert.match(await result.textContent(), /9 \/ 10 \/ 11 · Means: 11 \(\+1\) \/ 10 \/ 11 \(\+1\)/);
  await read('Zero').click();
  assert.match(await result.textContent(), /-1 \(-1\) \/ 0 \/ 1 \(\+1\).*undefined/);
  await read('Zero').click();
  assert.equal(await result.count(), 0);

  await page.click('[data-tab="sweep"]');
  await page.selectOption('#mc-sweep-param','rate');
  await fill({...batch, 'sweep-from':0, 'sweep-to':1, 'sweep-count':2});
  await page.click('#mc-sweep-run');
  const peek = page.locator('.sweep-peek[aria-label^="Opposed,"]');
  await peek.waitFor();
  assert.match(await peek.textContent(), /0.5 · 8\/8/);
  await peek.press('Enter');
  assert.deepEqual(await page.locator('.sweep-group').allTextContents(), ['Lower 4','Same 0','Higher 4']);
  await page.click('.sweep-back');
  assert.ok(await peek.evaluate(b => document.activeElement === b));
  await page.selectOption('#mc-sweep-param2','other');
  await fill({'sweep-to':2, 'sweep-count':3, 'sweep2-from':0, 'sweep2-to':2, 'sweep2-count':3});
  await page.click('#mc-sweep-run');
  await page.selectOption('#mc-grid-metric',{label:'Peak'});
  assert.deepEqual(await page.locator('.grid-table tbody td:not(:first-child)').allTextContents(),
    ['0','0','0','0','1','0','0','0','0']);
  assert.match(await page.textContent('#mc-grid-inter'), /corners: 0 .*Interior values can differ/s);
};
