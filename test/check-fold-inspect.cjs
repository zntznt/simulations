module.exports = async function checkFold(page, assert) {
  const ids = await page.evaluate(() => {
    app._clearAll();
    const d = app.diagram;
    d.loadJSON(dslParse(`economy v1
seed: supply
source Truck @ 100,150
pool Store @ 280,150 = 5 cap=5
pool Shelf @ 540,150 = 8 cap=8
Truck -> Store : 3
Store -> Shelf : 2
group "Supplier" @ 20,40 340x220`));
    // Leave the shelf full for step 1, then let it drain. Seeded demand
    // exercises the random stream while the group opens and closes.
    const shelf = [...d.nodes.values()].find(n => n.label === 'Shelf');
    const sales = d.addNode(new MNode(NodeType.DRAIN, 750, 150));
    const demand = d.addConnection(new MConnection(shelf.id, sales.id));
    demand.rateMode = RateMode.FORMULA;
    demand.formula = 'randomInt(1, 3)';
    window.untouched = new SimEngine(Diagram.analysisCopy(d.toJSON()));
    untouched.reset();
    app._resetHistory();
    app.engine.reset();
    app.renderer.render();
    app.renderer.fitView();
    const [truck, store] = d.nodes.keys(), [group] = d.groups.keys(), [, wire] = d.connections.keys();
    app.editor._select(group, 'group');
    return { truck, store, group, wire };
  });
  await page.selectOption('#group-reading', ids.store);
  await page.click('#group-fold');
  await page.click('#btn-step');
  const inspect = id => page.locator('[data-inspect="' + id + '"]');
  const view = () => page.evaluate(() => {
    const r = app.renderer;
    return JSON.stringify([app.engine.captureState(), app._undoStack, app._redoStack,
      app._selectedId, app._selectedType, r._scale, r._panX, r._panY]);
  });
  const visit = async id => {
    const before = await view();
    await inspect(id).press('Enter');
    assert.ok(await page.evaluate(id => app._selectedId === id && !app.renderer.isHidden(id), id));
    assert.ok(await page.locator('#fold-back').evaluate(el => document.activeElement === el));
    await page.click('#fold-back');
    assert.equal(await view(), before);
    assert.ok(await inspect(id).evaluate(el => document.activeElement === el));
  };
  assert.equal(await page.locator('.grp-value').textContent(), '5');
  assert.equal(await page.locator('.grp-stuck').textContent(), '1 blocked');
  assert.match(await inspect(ids.truck).innerText(), /Truck · blocked/);
  await visit(ids.truck);
  const crossing = page.locator('[data-crossing]');
  const back = page.locator('[data-boundary-group]');
  assert.equal(await crossing.count(), 1); // Truck → Store stays internal.
  assert.match(await crossing.innerText(), /Out · Store → Shelf/);
  assert.equal(await crossing.locator('span').innerText(), '0');
  const groupView = await view();
  await crossing.press('Enter');
  assert.ok(await back.evaluate(el => document.activeElement === el));
  await back.press('Enter');
  assert.equal(await view(), groupView);
  assert.ok(await crossing.evaluate(el => document.activeElement === el));
  await crossing.click();
  assert.ok(await page.evaluate(({ wire }) => app.renderer.connPolyline(wire)[0].x === 360, ids));
  assert.match(await inspect(ids.store).innerText(), /Store/);
  assert.match(await inspect(ids.truck).innerText(), /Truck · blocked/);
  await visit(ids.store);
  await visit(ids.truck);
  await page.evaluate(() => app._scrubTo(0));
  assert.equal(await inspect(ids.truck).count(), 0);
  assert.ok(await inspect(ids.store).isVisible());
  await page.evaluate(() => app._exitScrub());
  assert.ok(await inspect(ids.truck).isVisible());
  await page.click('#btn-step');
  assert.equal(await inspect(ids.truck).count(), 0);
  assert.equal(await page.locator('.grp-value').textContent(), '3');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => !app._wide);
  await visit(ids.store);
  await back.click();
  assert.equal(await crossing.locator('span.changed').innerText(), '0 → 2');
  await page.evaluate(() => app._scrubTo(0));
  assert.equal(await crossing.locator('span').innerText(), '—');
  await page.evaluate(() => app._exitScrub());
  assert.equal(await crossing.locator('span').innerText(), '0 → 2');
  await crossing.click();
  await back.click();
  const same = await page.evaluate(() => {
    const state = engine => {
      const { json, ...runtime } = engine.captureState();
      return JSON.stringify([runtime, json.connections]);
    };
    while (untouched.step < app.engine.step) untouched.doStep();
    for (let i = 0; i < 20; i++) {
      if (state(app.engine) !== state(untouched)) return false;
      untouched.doStep();
      app.engine.doStep();
    }
    return state(app.engine) === state(untouched);
  });
  assert.ok(same, 'fold visits preserve every subsequent reading, history and random draw');
  // Decimation merges two steps. Do not present the sum as a single step
  // or compare it to the last unrecorded live tick.
  const amount = await page.evaluate(id => {
    const e = app.engine, update = e.onStep;
    e.onStep = null;
    try { while (e.step < 601 && !e.ended) e.doStep(); }
    finally { e.onStep = update; }
    app.renderer.render();
    return e.history.at(-1).flows.conns[id] || 0;
  }, ids.wire);
  assert.equal(await page.innerText('.fold-crossings small'), 'Total moved · steps 599–600');
  assert.equal(await crossing.locator('span').innerText(), String(amount));
  assert.equal(await crossing.locator('.changed').count(), 0);
};
