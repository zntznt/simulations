const { timingPair } = require('./check-linked.cjs');

// Visible numbers, keeping a sign only where it is written.
const numbers = text => (text.replace(/\u2212/g,'-').match(/[+-]?\d+(?:\.\d+)?/g) || []);
// Expected numbers must appear in this order. Labels, punctuation and extra
// numbers are free. A string such as '+3' needs its sign; a number does not.
function inOrder(text, expected) {
  let i = 0;
  for (const token of numbers(text)) {
    if (i === expected.length) break;
    const want = expected[i];
    if (typeof want === 'string' ? token === want : Number(token.replace(/^[+-]/,'')) === want) i++;
  }
  return i === expected.length;
}

async function checkReadings(page, assert) {
  const all = await page.evaluate(() => {
    const keys = ['modelFirst','trialFirst','shift','modelUnknown','trialUnknown','limit','at','elapsed','gap','state','canNext'];
    const source = app._comparisonView.session.current[0];
    const read = (baseline, trial, steps, origin, ordinal, at = 0) => {
      const side = Object.freeze({ ...source, baseline: Object.freeze(baseline), trial: Object.freeze(trial), steps, at });
      const result = lineUpReading(side, origin, ordinal);
      return Object.fromEntries(keys.map(k => [k, result[k]]));
    };
    const base = () => [0,0,1,1,1,1,1,1,1], trial = () => [0,0,0,1,1,2,2,2,3];
    const gap = () => [0,1,1,NaN,1,2];
    return {
      regular: [0,1,2,3].map(n => read(base(), trial(), 8, 3, n)),
      // The origin is the argument, neither a change nor the reading's own cursor.
      between: [0,1,2].map(n => read(base(), trial(), 8, 4, n, 7)),
      earlier: read([0,0,0,0,1], [0,1,1,1,1], 4, 0, 1),
      flat: [0,1].map(n => read([0,0,1,1,1], [0,0,0,0,0], 4, 2, n)),
      settled: read([0,1,1,1,1], [0,0,1,1,1], 4, 2, 1),
      short: read([0,1,1,1,1,1,1], [0,0,0], 6, 0, 1),
      beyond: read([0,1,1,1,1,1,1], [0,1,2], 6, 5, 1),
      ranShort: [1,2].map(n => read([0,1,1,1,1,1,1], [0,0,1], 6, 0, n)),
      gap: [0,1,2].map(n => read([0,1,1,1,1,1], gap(), 5, 0, n)),
      afterGap: read([0,1,1,1,1,1], gap(), 5, 4, 1),
      sparse: read([0,1,1,1], [0,,1,2], 3, 0, 1),
      lateTrial: read([0,1,1,1,1], [0,undefined,1,2,2], 4, 2, 1),
      lateModel: read([0,NaN,1,1], [0,0,1,1], 3, 0, 1),
      long: [3,4,5].map(n => read([0,1,1,1,1,1,1,1,1], [0,1,2,3,4,4,4,4,5], 8, 0, n)),
      brief: [3,4].map(n => read([0,0,1,1,1], [0,1,2,3,3], 4, 0, n)),
    };
  });
  const same = (actual, expected, why) =>
    assert.deepEqual(Object.fromEntries(Object.keys(expected).map(k => [k, actual[k]])), expected, why);

  const onset = { modelFirst:2, trialFirst:3, shift:1, trialUnknown:false, modelUnknown:false };
  same(all.regular[0], { ...onset, at:3, elapsed:0, gap:null, state:'ok', canNext:true }, 'origin');
  same(all.regular[1], { ...onset, at:5, elapsed:2, gap:2, state:'ok', canNext:true }, 'strictly after the origin');
  same(all.regular[2], { ...onset, at:8, elapsed:5, gap:3, state:'ok', canNext:false }, 'last change');
  same(all.regular[3], { ...onset, at:8, elapsed:5, gap:null, state:'unmatched', canNext:false }, 'ran out');
  same(all.between[0], { ...onset, at:4, elapsed:0, gap:null, state:'ok', canNext:true }, 'arbitrary origin');
  same(all.between[1], { at:5, elapsed:1, gap:1, state:'ok', canNext:true }, 'first gap is from the origin');
  same(all.between[2], { at:8, elapsed:4, gap:3, state:'ok', canNext:false }, 'later gap is from the prior mark');
  same(all.earlier, { modelFirst:4, trialFirst:1, shift:-3, trialUnknown:false, modelUnknown:false, at:1 }, 'an earlier trial is negative');

  same(all.flat[0], { at:2, elapsed:0, gap:null, canNext:false }, 'flat origin');
  same(all.flat[1], { modelFirst:2, trialFirst:null, shift:null, trialUnknown:false, modelUnknown:false,
    at:2, elapsed:0, gap:null, state:'flat', canNext:false }, 'flat');
  same(all.settled, { trialFirst:2, shift:1, at:2, elapsed:0, gap:null, state:'flat', canNext:false }, 'flat after the origin');

  same(all.short, { trialFirst:null, shift:null, gap:null, state:'ended', canNext:false }, 'short is not flat');
  same(all.beyond, { gap:null, state:'ended', canNext:false }, 'origin after the series');
  same(all.ranShort[0], { at:2, elapsed:2, gap:2, state:'ok', canNext:false }, 'truncated after a change');
  same(all.ranShort[1], { at:2, elapsed:2, gap:null, canNext:false }, 'truncated keeps its last mark');
  assert.ok(['ended','unmatched'].includes(all.ranShort[1].state), all.ranShort[1].state);

  same(all.gap[0], { modelFirst:1, trialFirst:1, shift:0, trialUnknown:false, modelUnknown:false, at:0, state:'ok', canNext:true }, 'gap after both onsets');
  same(all.gap[1], { at:1, elapsed:1, gap:1, state:'ok', limit:'unknown', canNext:false }, 'a later change cannot be numbered');
  same(all.gap[2], { gap:null, state:'unknown', canNext:false }, 'never bridge a gap');
  assert.ok(all.gap[2].at < 3, 'an unknown mark stays before the gap');
  same(all.afterGap, { at:5, elapsed:1, gap:1, state:'ok', canNext:false }, 'an origin after a gap is readable');
  same(all.sparse, { trialFirst:null, shift:null, trialUnknown:true, gap:null, state:'unknown', canNext:false }, 'a hole is a gap');
  same(all.lateTrial, { modelFirst:1, trialFirst:null, shift:null, trialUnknown:true,
    at:3, elapsed:1, gap:1, state:'ok', canNext:false }, 'unknown onset, known later change');
  same(all.lateModel, { modelFirst:null, trialFirst:2, shift:null, modelUnknown:true, at:2, state:'ok' }, 'unknown model onset');

  same(all.long[1], { at:4, elapsed:4, gap:1, state:'ok', canNext:true }, 'the longer side continues');
  same(all.long[2], { at:8, elapsed:8, gap:4, state:'ok', canNext:false }, 'to its own horizon');
  same(all.brief[0], { at:3, elapsed:3, gap:1, state:'ok', canNext:false }, 'the shorter side ends');
  same(all.brief[1], { at:3, elapsed:3, gap:null, state:'unmatched', canNext:false }, 'at its own last mark');
}

module.exports = async function checkLineUp(page, assert) {
  const { before, ready, side, field, turn, dia } = await timingPair(page, assert);
  await checkReadings(page, assert);

  const trigger = dia('lineup'), panel = dia('lineup-panel');
  const next = dia('lineup-next'), prev = dia('lineup-prev'), exit = dia('lineup-exit');
  const rows = page.locator('#diagrams [data-dia="lineup-row"]');
  const row = name => rows.filter({ hasText: new RegExp(name,'i') });
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]));
  const at = () => page.evaluate(() => app._comparisonView.session.current.map(x => x.at));
  const off = button => button.evaluate(el => el.disabled || el.getAttribute('aria-disabled') === 'true');
  const reachable = async target => await target.isVisible() && target.evaluate(el =>
    !el.disabled && !el.readOnly && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[inert]'));
  const focused = button => button.evaluate(el => el === document.activeElement);
  const shows = async (name, expected) => {
    assert.equal(await row(name).count(), 1, 'one row names ' + name);
    assert.ok(await row(name).isVisible());
    const text = await row(name).innerText();
    assert.ok(inOrder(text, expected), name + ': expected ' + expected.join(', ') + ' in "' + text + '"');
    return text;
  };

  // Each origin is chosen by following that side's own trial.
  for (const i of [0,1]) {
    await field(i,'tried').locator('..').click();
    await field(i,'next-change').click();
  }
  assert.deepEqual(await at(), [10,8]);
  // A known absence of change must not be relabelled as missing because
  // the opposite trace has an unobserved sample.
  assert.deepEqual(await page.evaluate(() => {
    const baseline = [0,0,0], trial = [0,null,1];
    return [{ baseline, trial }, { baseline:trial, trial:baseline }].map(side => {
      const r = lineUpReading({ ...side, steps:2 },0,0);
      return [r.modelUnknown, r.trialUnknown, r.limit];
    });
  }), [[false,true,'unknown'],[true,false,'flat']]);
  const original = await live();
  const pair = await page.evaluateHandle(() => app._comparisonView.session.current);
  const local = async () => Promise.all([0,1].flatMap(i => [
    field(i,'step').inputValue(), field(i,'since').textContent(), field(i,'return-step').textContent(),
    field(i,'tried').locator('..').getAttribute('aria-pressed'), field(i,'tried').textContent()]));
  const chosen = await local();
  const unchanged = async () => {
    assert.ok(await pair.evaluate(x => x === app._comparisonView.session.current), 'a preview never replaces the pair');
    assert.deepEqual(await at(), [10,8]);
  };
  const returned = async how => {
    assert.ok(await panel.isHidden(), how + ' closes the panel');
    assert.ok(await page.locator('#diagrams').isVisible(), how + ' leaves Compare open');
    assert.ok(await focused(trigger), how + ' restores focus');
    await unchanged();
    assert.deepEqual(await local(), chosen, how + ' restores both local follows');
  };

  await page.evaluate(() => {
    const run = window.lineUpOriginalRun = traceRun;
    window.lineUpRuns = 0;
    traceRun = (...args) => { window.lineUpRuns++; return run(...args); };
  });
  try {
    assert.ok(await trigger.isVisible(), 'available during a local follow');
    assert.ok(await panel.isHidden());

    // By keyboard.
    await trigger.press('Enter');
    assert.ok(await panel.isVisible());
    assert.equal(await rows.count(), 2);
    assert.ok(await off(prev), 'nothing before the origin');
    await shows('Market', [7,10,'+3',10]);
    await shows('Served', [5,8,'+3',8]);
    await next.press('Enter');
    await shows('Market', [7,10,'+3',10,11,1,1]);
    await shows('Served', [5,8,'+3',8,13,5,5]);
    await next.press('Space');
    await shows('Market', [7,10,'+3',10,12,2,1]);
    await shows('Served', [5,8,'+3',8,18,10,5]);
    await unchanged();
    await prev.press('Enter');
    await shows('Market', [7,10,'+3',10,11,1,1]);
    await shows('Served', [5,8,'+3',8,13,5,5]);
    await page.keyboard.press('Escape');
    await returned('Escape');

    // By pointer, until neither side has another change.
    const changes = await page.evaluate(() => app._comparisonView.session.current.map(x =>
      traceChanges(x.trial).filter(t => t > x.at)));
    const counts = changes.map(x => x.length), longest = Math.max(...counts), shortest = Math.min(...counts);
    assert.ok(shortest >= 2 && shortest < longest, 'one side runs out first: ' + counts);
    const names = ['Market','Served'], origins = [10,8], firsts = [[7,10,'+3'],[5,8,'+3']];
    await trigger.click();
    for (let n = 1; n <= longest; n++) {
      assert.ok(!await off(next), 'Next while either side continues, at ' + n);
      await next.click();
      if (n > 3 && n !== shortest && n !== shortest+1 && n !== longest) continue;
      for (const i of [0,1]) {
        const t = changes[i][n-1], origin = origins[i];
        if (t !== undefined) {
          const gap = t - (changes[i][n-2] ?? origin);
          await shows(names[i], [...firsts[i], origin, t, t-origin, gap]);
        } else {
          const text = await shows(names[i], firsts[i]);
          assert.match(text, /unmatched|\bno\b|\bnone\b|ended|ran out|missing|without/i, 'the unmatched side says so');
        }
      }
    }
    assert.ok(await off(next), 'neither side has another change');
    await unchanged();
    let back = 0;
    while (!await off(prev) && back <= longest) { await prev.click(); back++; }
    assert.equal(back, longest, 'Previous returns through every position to the origin');
    await shows('Market', [7,10,'+3',10]);
    await shows('Served', [5,8,'+3',8]);
    await next.click();
    await exit.click();
    await returned('Exit');

    // Escape still works from the last position, where Next is unavailable.
    await trigger.press('Enter');
    for (let n = 0; n < longest; n++) await next.press('Enter');
    assert.ok(await off(next));
    await page.keyboard.press('Escape');
    await returned('Escape at the end');

    await page.setViewportSize({ width:390, height:844 });
    await page.waitForFunction(() => !app._wide);
    await trigger.click();
    await next.click();
    await next.click();
    await shows('Market', [7,10,'+3',10,12,2,1]);
    await shows('Served', [5,8,'+3',8,18,10,5]);
    assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth+1));
    await exit.click();
    assert.ok(await panel.isHidden());
    assert.ok(await focused(trigger));
    await unchanged();
    await page.setViewportSize({ width:1280, height:720 });
    await page.waitForFunction(() => app._wide);

    assert.equal(await page.evaluate(() => window.lineUpRuns), 0, 'lining up reads completed samples only');
    assert.equal(await live(), original);
  } finally {
    await page.evaluate(() => {
      traceRun = window.lineUpOriginalRun;
      delete window.lineUpOriginalRun;
      delete window.lineUpRuns;
    });
  }

  // Only one temporary view at a time, whichever was first.
  const leave = async () => { if (await panel.isVisible()) await exit.click(); };
  const holding = () => page.evaluate(() => !!app._comparisonView.holding);
  await dia('link').click();
  const hold = dia('hold');
  await hold.focus();
  await page.keyboard.down('Space');
  assert.ok(await holding());
  await trigger.evaluate(el => el.click());
  assert.ok(!(await holding() && await panel.isVisible()), 'no line up during a hold');
  await page.keyboard.up('Space');
  await leave();
  await trigger.click();
  assert.ok(await panel.isVisible());
  if (await reachable(hold)) {
    await hold.focus();
    await page.keyboard.down('Space');
    assert.ok(!(await holding() && await panel.isVisible()), 'no hold during a line up');
    await page.keyboard.up('Space');
  }
  await leave();
  assert.deepEqual(await at(), [10,8]);

  // An edit is either out of reach or ends the line up.
  await trigger.click();
  if (await reachable(field(1,'value'))) {
    await turn(1,'4');
    assert.ok(await panel.isHidden(), 'an edit ends the line up');
  }
  await leave();

  // Shared needs a fixed Rate on both sides. Desk has none, so compare a copy.
  await page.evaluate(() => localStorage.setItem('sim_library',
    JSON.stringify([{ name:'Chain', data:app.diagram.toJSON() }])));
  await field(1,'change').click();
  await page.locator('[data-entry]').filter({ hasText:'Chain' }).first().click();
  await ready();
  for (const i of [0,1]) {
    await side(i).locator('[data-pick="setting"]').click();
    await field(i,'find').fill('Rate');
    await field(i,'choices').locator('button')
      .filter({ has: page.locator('b', { hasText: /^Rate$/ }) }).first().click();
    await ready();
  }
  await turn(0,'1');
  await turn(1,'3');
  const shared = dia('shared'), sharedPanel = dia('shared-panel');
  await shared.click();
  assert.ok(await sharedPanel.isVisible());
  await trigger.evaluate(el => el.click());
  assert.ok(!(await sharedPanel.isVisible() && await panel.isVisible()), 'no line up during shared rates');
  if (await sharedPanel.isVisible()) await dia('shared-back').click();
  await leave();
  await trigger.click();
  assert.ok(await panel.isVisible(), 'any measured pair can line up');
  await shared.evaluate(el => el.click());
  assert.ok(!(await sharedPanel.isVisible() && await panel.isVisible()), 'no shared rates during a line up');
  await leave();
  if (await sharedPanel.isVisible()) await dia('shared-back').click();
  assert.equal(await page.evaluate(() => JSON.stringify(app.diagram.toJSON())), before);
};
