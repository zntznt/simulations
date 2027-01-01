module.exports = async function checkFold(page, assert) {
  const load = () => page.evaluate(() => {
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
    const [truck, store] = d.nodes.keys(), [group] = d.groups.keys(), [inner, wire] = d.connections.keys();
    app.editor._select(group, 'group');
    return { truck, store, shelf: shelf.id, group, inner, wire };
  });
  const foldAndStep = async ids => {
    await page.selectOption('#group-reading', ids.store);
    await page.click('#group-fold');
    await page.click('#btn-step');
  };
  const inspect = id => page.locator('[data-inspect="' + id + '"]');
  const view = () => page.evaluate(() => {
    const r = app.renderer;
    return JSON.stringify([app.engine.captureState(), app._undoStack, app._redoStack,
      app._selectedId, app._selectedType, r._scale, r._panX, r._panY]);
  });
  await checkHops();
  const ids = await load();
  await foldAndStep(ids);

  // One hop from the inspected node to a wire on it keeps the way back.
  async function checkHops() {
    const ids = await load();
    await foldAndStep(ids);
    const select = (id, type) => page.evaluate(([id, type]) => app.editor._select(id, type), [id, type]);
    const foldBack = page.locator('#fold-back');
    const members = () => page.evaluate(id => [...app.diagram.groups.get(id).folded], ids.group);
    const shut = await members();
    assert.deepEqual(shut, [ids.truck, ids.store]);
    const goBack = async (before, node) => {
      await foldBack.press('Enter');
      assert.equal(await view(), before);
      assert.deepEqual(await members(), shut);
      assert.ok(await inspect(node).evaluate(el => document.activeElement === el));
      assert.equal(await foldBack.count(), 0);
    };

    // The reported case, with a real click on Truck → Store.
    const before = await view();
    await inspect(ids.truck).click();
    const at = await page.evaluate(id => {
      const r = app.renderer, box = r.svg.getBoundingClientRect(), pts = r.connPolyline(id);
      const p = polyPointAt(pts, polyLength(pts) * 0.3);
      return { x: box.left + r._panX + p.x * r._scale, y: box.top + r._panY + p.y * r._scale };
    }, ids.inner);
    await page.mouse.click(at.x, at.y);
    assert.equal(await page.evaluate(() => app._selectedId), ids.inner);
    assert.match(await foldBack.innerText(), /Back to Supplier/);
    await goBack(before, ids.truck);

    // Resource and state wires, from the group and from its boundary wire. The state wire
    // is added only now: it lies over Truck → Store and could take the click above.
    const state = await page.evaluate(({ shelf, truck }) => {
      const wire = app.diagram.addConnection(new MConnection(shelf, truck, ConnectionType.STATE));
      app.renderer.render();
      return wire.id;
    }, ids);
    for (const [origin, type] of [[ids.group, 'group'], [ids.wire, 'conn']]) {
      await select(origin, type);
      const before = await view();
      for (const wire of [ids.inner, state]) {
        await inspect(ids.truck).click();
        await select(wire, 'conn');
        assert.equal(await foldBack.count(), 1);
        await select(ids.truck, 'node');
        assert.equal(await foldBack.count(), 1);
        await select(wire, 'conn');
        await page.evaluate(() => app.renderer.setPan(app.renderer._panX + 70, app.renderer._panY - 30));
        await goBack(before, ids.truck);
      }
    }
    // The boundary wire is itself on the inspected endpoint.
    const boundary = await view();
    await inspect(ids.store).click();
    await select(ids.wire, 'conn');
    await goBack(boundary, ids.store);

    // Each of these ends the visit, and selecting the wire again does not revive it.
    const ends = async (leave, { from = [ids.group, 'group'], node = ids.truck, hop = ids.inner } = {}) => {
      await page.evaluate(id => {
        const group = app.diagram.groups.get(id);
        if (!app.renderer.isFolded(group)) app._toggleFold(id);
      }, ids.group);
      await select(...from);
      await inspect(node).click();
      await select(hop, 'conn');
      assert.equal(await foldBack.count(), 1);
      await leave();
      assert.equal(await foldBack.count(), 0);
      await select(hop, 'conn');
      assert.equal(await foldBack.count(), 0);
    };
    const boundaryVisit = { from: [ids.wire, 'conn'], node: ids.store, hop: ids.wire };
    await ends(() => select(ids.wire, 'conn'));   // not on Truck
    await ends(() => select(ids.store, 'node'));  // a second hop
    await ends(() => select(null, null));
    await ends(() => page.evaluate(id => { app._toggleFold(id); app._toggleFold(id); }, ids.group), boundaryVisit);
    await ends(() => page.evaluate(id => {
      const shelf = app.diagram.nodes.get(id), x = shelf.x;
      shelf.x = 340;
      app.renderer.render();
      shelf.x = x;
      app.renderer.render();
    }, ids.shelf));
    await ends(() => page.evaluate(id => {
      app.diagram.removeConnection(id);
      app.renderer.render();
    }, ids.wire), { from: [ids.wire, 'conn'] });
    await ends(() => page.evaluate(() => {
      app.diagram.loadJSON(app.diagram.toJSON());
      app.renderer.render();
    }));
  }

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
