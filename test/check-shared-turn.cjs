// One number as the rate on both sides: the trials can split from each other
// at a step where neither side's own first change says anything about it.
module.exports = async function checkSharedTurn(page, assert) {
  await page.evaluate(() => {
    const a = window.app;
    a._dismissWelcome();
    const model = cap => {
      const d = new Diagram();
      d.loadJSON(dslParse('economy v1\nseed: shared\nsource Feed @ 100,100\npool Bin @ 320,100 = 0 cap=' + cap + '\nFeed -> Bin : 1'));
      return d.toJSON();
    };
    localStorage.setItem('sim_library', JSON.stringify([{ name: 'Large', data: model(6) }]));
    a._clearAll();
    a.diagram.loadJSON(model(3));
    a._resetHistory();
    a.engine.reset();
    a.renderer.render();
    a._knobWatch = [...a.diagram.nodes.values()].find(n => n.label === 'Bin').id;
    a._openKnob([...a.diagram.connections.keys()][0]);
  });
  await page.fill('#knob-steps', '3');
  await page.press('#knob-steps', 'Tab');
  await page.waitForFunction(() => app._knob.steps === 3 && app._played());
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]));
  const before = await live();

  const dia = key => page.locator('#diagrams [data-dia="' + key + '"]').first();
  const side = i => page.locator('.dia-side').nth(i);
  const field = (i, key) => side(i).locator('[data-dia="' + key + '"]');
  const ready = () => page.waitForSelector('#diagrams[data-view="pair"][aria-busy="false"]');
  const choose = async (i, kind, text) => {
    await side(i).locator('[data-pick="' + kind + '"]').click();
    await field(i, 'find').fill(text);
    await field(i, 'choices').locator('button').first().click();
    await ready();
  };
  await page.click('#dia-open');
  await page.locator('[data-entry]').first().click();
  await ready();
  await choose(1, 'setting', 'Capacity');
  assert.ok(await dia('shared').isHidden(), 'a rate and a capacity share nothing');
  for (const i of [0, 1]) {
    await choose(i, 'setting', 'Rate');
    await choose(i, 'listener', 'Bin');
    assert.equal(await field(i, 'step').getAttribute('max'), '3');
    assert.equal(await field(i, 'value').inputValue(), '1');
  }
  assert.ok(await dia('shared').isVisible());
  assert.ok(await dia('shared-panel').isHidden());

  // Different local steps must survive an audition of both sides at one step.
  await field(0, 'step').press('Home');
  await field(1, 'step').press('End');
  const fields = ['value', 'step', 'model', 'tried', 'gap', 'outcome'];
  const view = () => page.evaluate(keys => [...document.querySelectorAll('.dia-side')].map(s =>
    [...keys.map(k => { const el = s.querySelector('[data-dia="' + k + '"]'); return el.value || el.textContent; }),
      s.querySelector('[data-dia=plot]').innerHTML]), fields);
  const pair = () => page.evaluateHandle(() => app._comparisonView.session.current);
  const sameAs = handle => handle.evaluate(x => x === app._comparisonView.session.current);
  const shown = await view(), original = await pair();

  const rates = page.locator('#diagrams [data-rate]');
  const pressed = page.locator('#diagrams [data-rate][aria-pressed=true]');
  const open = async () => {
    await dia('shared').click();
    const initial = page.locator('#diagrams [data-rate][tabindex="0"]');
    await initial.waitFor();
    await initial.press('Enter');
    await pressed.waitFor();
  };
  await open();
  assert.ok(await dia('shared-panel').isVisible());
  const values = await rates.evaluateAll(list => list.map(b => Number(b.dataset.rate)));
  assert.ok(values.length <= 9 && values.every((v, i) => !i || v > values[i - 1]));
  for (const v of [0, 1, 2, 10]) assert.ok(values.includes(v), 'rate ' + v);
  assert.equal(await pressed.getAttribute('data-rate'), '1');
  assert.equal(await pressed.getAttribute('data-result'), 'match');
  assert.ok(await dia('shared-jump').isHidden());

  // Follow the mark, as someone who does not know the answer would.
  const split = page.locator('#diagrams [data-rate][data-result=split]').first();
  assert.ok(await split.isVisible());
  await split.click();
  assert.equal(await pressed.getAttribute('data-rate'), '2');
  assert.match(await dia('shared-reading').textContent(), /splits at step 2.*Bin 3.*Bin 4/);
  await dia('shared-jump').click();
  const at = async key => [await field(0, key).evaluate(el => el.value || el.textContent), await field(1, key).evaluate(el => el.value || el.textContent)];
  assert.deepEqual(await at('step'), ['2', '2']);
  assert.deepEqual(await at('tried'), ['3', '4']);
  assert.ok(await sameAs(original), 'an audition is not a trial');
  assert.equal(await live(), before);

  await dia('shared-back').click();
  assert.ok(await dia('shared-panel').isHidden());
  assert.deepEqual(await view(), shown);
  assert.ok(await sameAs(original));

  // By keyboard, then Escape from the split.
  await open();
  await pressed.press('ArrowRight');
  assert.equal(await pressed.getAttribute('data-rate'), '2');
  assert.ok(await pressed.evaluate(b => b === document.activeElement));
  await page.keyboard.press('ArrowLeft');
  assert.equal(await pressed.getAttribute('data-rate'), '1');
  await page.keyboard.press('ArrowRight');
  await dia('shared-jump').press('Enter');
  await page.keyboard.press('Escape');
  assert.ok(await dia('shared-panel').isHidden());
  assert.ok(await page.locator('#diagrams').isVisible(), 'Escape leaves the audition only');
  assert.deepEqual(await view(), shown);
  assert.ok(await sameAs(original));

  // Leaving at once cancels the measurements. Nothing arrives afterwards.
  await page.evaluate(async () => {
    const v = app._comparisonView, pending = v.openShared();
    v.el('shared-back').click();
    await pending;
  });
  assert.ok(await dia('shared-panel').isHidden());
  assert.equal(await rates.count(), 0);
  assert.deepEqual(await view(), shown);

  // Both trials at once, each at the step it had.
  await open();
  await split.click();
  await dia('shared-jump').click();
  await dia('shared-try').click();
  await ready();
  assert.ok(await dia('shared-panel').isHidden());
  assert.deepEqual(await at('value'), ['2', '2']);
  assert.deepEqual(await at('step'), ['0', '3']);
  assert.deepEqual(await page.evaluate(() => app._comparisonView.session.current.map(x => [x.first, x.trial])),
    [[1, [0, 2, 3, 3]], [1, [0, 2, 4, 6]]], 'each side first changes at 1, the sides part at 2');
  assert.equal(await live(), before, 'a shared trial is private');

  // Linked values survive an audition, and cannot be held during it.
  await dia('link').click();
  const linked = await pair();
  await open();
  assert.ok(await dia('hold').isDisabled());
  await page.keyboard.press('Escape');
  assert.ok(await dia('hold').isEnabled());
  assert.ok(await sameAs(linked));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => !app._wide);
  await open();
  assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await dia('shared-back').click();
  await page.setViewportSize({ width: 1280, height: 720 });

  const session = await page.evaluate(async () => {
    const base = (cap, wire) => {
      // Parsing fixtures generates throwaway IDs. Only the fixture builder may restore them.
      const seq = _idSeq;
      try { return dslParse('economy v1\nseed: shared\nsource Feed\npool Bin = 0 cap=' + cap + '\nFeed -> Bin : ' + wire); } finally { _idSeq = seq; }
    };
    const make = (left, right) => new ComparisonSession({ name: 'Left', base: left }, { name: 'Right', base: right });
    const input = (s, i, { key = 'rate', value, steps = 3, at = steps } = {}) => {
      const { controls, listeners } = s.source(i), control = controls.find(c => c.key === key);
      return { control, listener: listeners.find(n => n.label === 'Bin'), value: value ?? control.value, steps, at };
    };
    const never = () => false, out = {};

    // The two meet again after one different step.
    const s = make(base(3, '1'), base(3, '1 every=2'));
    out.empty = s.commonRates();
    const current = await s.preview(input(s, 0, { at: 1 }), input(s, 1, { at: 2 }));
    const progress = [], samples = await s.sampleRates(never, (done, total) => progress.push([done, total]));
    const two = samples.find(x => x.value === 2), one = samples.find(x => x.value === 1);
    out.two = [two.first, two.again, two.last, two.incomplete, ...two.pair.map(x => [x.at, x.trial])];
    out.reused = one.pair.every((x, i) => x.trial === current[i].trial && x.baseline === current[i].baseline);
    out.frozen = samples.every(x => Object.isFrozen(x.pair) && x.pair.every(y => Object.isFrozen(y) && Object.isFrozen(y.trial)));
    out.progress = progress.length === samples.length && progress.every(([done, total], i) => done === i + 1 && total === samples.length);
    out.rates = String(samples.map(x => x.value)) === String(s.commonRates());
    out.kept = s.current === current && !s.busy;

    // Every way to be overtaken publishes nothing.
    let stop = false;
    out.cancelled = [await s.sampleRates(() => true), await s.sampleRates(() => stop, () => { stop = true; })];
    const waiting = s.sampleRates(never);
    s.cancel();
    out.cancelled.push(await waiting);
    const moved = s.sampleRates(never);
    s.scrub(0, 0);
    out.cancelled.push(await moved);
    try { s.tryRates(two); } catch { out.outdated = true; }
    const closing = s.sampleRates(never);
    s.close();
    out.cancelled.push(await closing);

    // Equal as far as both go is not a match to a longer horizon.
    const short = make(base(3, '1'), base(6, '1'));
    await short.preview(input(short, 0), input(short, 1, { steps: 5 }));
    const zero = (await short.sampleRates(never)).find(x => x.value === 0);
    out.short = [zero.first, zero.again, zero.last, zero.incomplete];
    // Another kind of setting on one side, or on both.
    await short.preview(input(short, 0), input(short, 1, { key: 'capacity' }));
    out.mixed = [short.commonRates(), await short.sampleRates(never)];
    await short.preview(input(short, 0, { key: 'capacity' }), input(short, 1, { key: 'capacity' }));
    out.capacities = short.commonRates();
    short.close();
    const formula = make(base(3, '(1)'), base(3, '1'));
    out.formula = formula.source(0).controls.some(c => c.key === 'rate');
    formula.close();
    out.gap = ComparisonSession.sharedHistory([0, 1, NaN, 2, 3], [0, 2, 2, 2, 4], 4);
    return out;
  });
  assert.deepEqual(session, {
    empty: [], two: [2, 3, 3, false, [1, [0, 2, 3, 3]], [2, [0, 2, 2, 3]]],
    reused: true, frozen: true, progress: true, rates: true, kept: true,
    cancelled: [null, null, null, null, null], outdated: true,
    short: [null, null, 3, true], mixed: [[], []], capacities: [], formula: false,
    gap: { first: 1, again: null, last: 4, incomplete: true }
  });
  assert.equal(await live(), before);
};
