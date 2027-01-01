'use strict';

// Two things a turn hides: a setting nobody listed that now does less, and a request that
// the same delivery covers up. Both are found from visible controls, on copies only.
module.exports = async function checkDiscovery(page, assert) {
  const $ = id => page.locator('#' + id);
  const ready = () => page.waitForFunction(() => app._knob && app._played()
    && (!app._flowOn() || app._knob.flow?.key === app._knob.flowKey)
    && app._mixed().every(x => {
      const m = app._knob.meters.get(app._knobRef(x));
      return m && m.now.size === m.points.length;
    }));
  const enter = async (field, value) => { await field.fill(String(value)); await field.press('Enter'); await ready(); };
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]));

  // ── What else changed ──
  await $('field-entry').click();
  await page.getByRole('button', { name: 'Load Megafactory Line', exact: true }).click();
  await $('guard-confirm').click();
  const seed = page.getByRole('textbox', { name: 'Run seed', exact: true });
  await seed.fill('perf');
  await seed.press('Enter');
  assert.equal(await page.evaluate(() => app.diagram.seed), 'perf');
  await $('field-entry').click();
  await ready();
  await enter($('knob-steps'), 80);
  await $('knob-watch').selectOption({ label: 'Shipping' });
  await $('field-any').selectOption({ label: 'Circuit Lab, Consumes' });
  await ready();
  const { lab, owner, station } = await page.evaluate(() => {
    const k = app._knob, x = [...k.all.values()].find(x => x.name === 'Assembly Station' && x.key === 'processTime');
    window.discoveries = [];
    document.addEventListener('field-discovery', e => window.discoveries.push([...e.detail]));
    return { lab: app._knobRef(k), owner: app._knobRef(x), station: x.id };
  });
  const strip = ref => page.locator(`#knob-held-list li[data-ref="${ref}"]`);
  const amount = strip(lab).locator('input[type=number]');
  assert.equal(await amount.inputValue(), '3');
  assert.equal(await strip(owner).count(), 0, 'the owner is not in the Mixer beforehand');

  const model = await live();
  const staged = () => page.evaluate(() => {
    const k = app._knob;
    return [[...k.tried], k.past.length, k.id, k.key, k.watch];
  });
  const scanFor = async text => {
    // Follow the change in response size, without searching for an owner by name or id.
    const hit = page.locator('.discover-hit').filter({ hasText: text });
    for (let i = 0; i < 10 && !await hit.count(); i++) {
      const scan = $('discover-scan');
      if (await scan.getAttribute('aria-disabled') === 'true') break;
      await scan.click();
      await page.waitForFunction(() => document.getElementById('discover-scan').getAttribute('aria-busy') !== 'true');
    }
    assert.equal(await hit.count(), 1, `a scan finds ${text}`);
    assert.ok(await hit.isVisible());
    assert.match(await hit.innerText(), /Assembly Station[\s\S]*Process time/);
    assert.ok(await hit.getAttribute('title'));
    await page.waitForFunction(id => window.discoveries.at(-1)?.includes(id), station);
    return hit;
  };

  await enter(amount, 9);
  await enter(amount, 10);
  const before = await staged();
  const hit = await scanFor('9 → 1 paths');
  assert.deepEqual(await staged(), before, 'a scan stages nothing');
  await hit.press('Enter');
  await page.waitForFunction(() => app._knob.map && app._cellRuns().length === app._knob.map.cols.length * app._knob.map.rows.length);
  assert.ok(await $('knob-map').isVisible());
  assert.equal(await $('knob-two').inputValue(), owner);
  // Lines between rows: process time changes the run at 9, and does nothing at 10.
  const splits = new Map(await $('knob-grid').evaluate(el => [...el.rows[0].cells].slice(1).map((th, i) =>
    [Number(th.textContent), [...el.rows].slice(1).filter(r => r.cells[i + 1].classList.contains('edge-y')).length])));
  assert.ok(splits.get(9) > 0);
  assert.equal(splits.get(10), 0);
  assert.deepEqual(await staged(), before, 'opening keeps the trial and the listener');
  await $('discover-back').click();
  await ready();
  assert.ok(await $('discover-back').isHidden());
  assert.ok(await $('knob-map').isHidden());
  assert.deepEqual(await staged(), before);

  // The other way around. What was found for the last turn must not pass for this one.
  await enter(amount, 9);
  assert.equal(await page.locator('.discover-hit').filter({ hasText: '9 → 1 paths' }).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.discoveries.at(-1)), []);
  await scanFor('1 → 9 paths');
  assert.equal(await live(), model);

  // ── Equal deliveries, unequal requests ──
  await $('knob-close').click();
  await $('btn-file-menu').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), $('btn-load').click()]);
  await chooser.setFiles({ name: 'delivery.econ', mimeType: 'text/plain', buffer: Buffer.from(`economy v1
source Feed @ 120,160
pool Bin @ 360,160 = 0 cap=1
Feed -> Bin : 1`) });
  await $('guard-confirm').click();
  await page.waitForFunction(() => app.diagram.nodes.size === 2);   // the factory has a Scrap Bin too
  const delivery = await live();
  await $('field-entry').click();
  await ready();
  await enter($('knob-steps'), 4);
  await $('knob-flow-on').click();
  await ready();
  const turn = async (label, value) => {
    await $('field-any').selectOption({ label });
    await ready();
    await enter($('knob-value'), value);
  };
  const chart = $('knob-flow-chart'), proof = $('proof-said');
  const says = text => page.waitForFunction(text => {
    const said = document.getElementById('proof-said').textContent, at = said.indexOf(text[0]);
    return at >= 0 && said.indexOf(text[1], at + text[0].length) >= 0;
  }, text);

  await turn('Feed → Bin, Rate', 3);
  await chart.press('Home');
  await chart.press('ArrowRight');
  assert.match(await $('knob-flow-said').textContent(), /Step 1: 1 → 1/);
  assert.equal(await $('knob-first').textContent(), 'No difference');
  await $('proof-read').click();
  await says(['Sent 1/1', 'Sent 1/3']);
  // From the reset the next different decision is at step 1, where the deliveries are equal.
  await chart.press('Home');
  await page.waitForFunction(() => !document.getElementById('proof-said').textContent.includes('Sent 1/3'));
  await $('proof-next').click();
  await says(['Sent 1/1', 'Sent 1/3']);
  assert.equal(await chart.getAttribute('aria-valuenow'), '1');

  await turn('Bin, Capacity', 3);
  assert.match(await $('knob-flow-said').textContent(), /Step 1: 1 → 3/);
  assert.doesNotMatch(await proof.textContent(), /Sent 1\/3/, 'no decision from the turn before');
  if (!(await proof.textContent()).trim()) await $('proof-read').click();
  await says(['Sent 1/1', 'Sent 3/3']);
  assert.equal(await live(), delivery);
};
