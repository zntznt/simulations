// Trying another route for a wire: redirect it, cut it, put it back and undo. For a fresh page with the app loaded.
//   await require('./check-routing.cjs')(page, assert)      assert(condition, message)
//
// A mine sends 20 a step to the depot, a well 5, and the store gets nothing. The well is staged at 9 all along.
// Per step then: depot 29 as wired, depot 9 and store 20 redirected, depot 9 and store 0 cut.
// With the mine staged at 0 every amount reads as in the cut. Only the flow tells them apart: 0, not absent.
module.exports = async function checkRouting(page, assert) {
  const AT = 17, STEPS = 40;
  await page.setViewportSize({ width: 1280, height: 720 });
  assert(await page.evaluate(() => typeof window.app._patchRoute) === 'function', 'routing: app._patchRoute is missing');

  const ids = await page.evaluate(() => {
    const app = window.app, d = app.diagram;
    app._dismissWelcome();
    app._clearAll();
    const pool = (x, y, label, n) => { const p = d.addNode(new MNode(NodeType.POOL, x, y)); p.label = label; if (n) p.setCount(n, '#90a4ae'); return p; };
    const wire = (a, b, rate) => { const c = d.addConnection(new MConnection(a.id, b.id)); c.rate = rate; return c; };
    const depot = pool(500, 150, 'Depot'), store = pool(500, 400, 'Store'), mine = pool(150, 250, 'Mine', 100000), well = pool(150, 80, 'Well', 100000);
    const main = wire(mine, depot, '20'), side = wire(well, depot, '5');
    d.seed = 'routing';
    app.engine.reset();
    for (let i = 0; i < 3; i++) app.engine.doStep();   // a run under way, so touching it shows
    app._resetHistory();
    app.renderer.render();
    for (const key of ['sim_try_compact', 'sim_dock']) localStorage.removeItem(key);
    app._compact = false; app._dockSizes = {}; app._syncDock(); app.renderer.fitView(44);
    app._knobWatch = depot.id;
    app.editor._select(side.id, 'conn');
    document.getElementById('try-change').click();
    return { depot: depot.id, store: store.id, main: main.id, side: side.id };
  });
  const refs = { main: `${ids.main} rate`, side: `${ids.side} rate` };

  const untouched = () => page.evaluate(() => {
    const { diagram, engine, _undoStack, _redoStack } = window.app;
    return JSON.stringify([diagram.toJSON(), engine.captureState(), _undoStack, _redoStack]);
  });
  const read = () => page.evaluate(({ ids, refs, AT }) => {
    const k = window.app._knob, amounts = r => r && [ids.depot, ids.store].map(id => [r.values.get(id)[AT], r.values.get(id)[r.last]]);
    const flow = k.flow && k.flow.key === k.flowKey ? [flowAt(k.flow.a, AT), flowAt(k.flow.b, AT)] : 'measuring';
    const said = [...document.querySelectorAll('#knob-flow-said *')].map(e => e.textContent).find(t => t.startsWith(`Step ${AT}:`));
    return JSON.stringify({
      before: amounts(k.before), after: k.played === k.value ? amounts(k.after) : 'playing', flow, said,
      side: k.tried.get(refs.side)?.value ?? null, main: k.tried.get(refs.main)?.value ?? null,
      watch: [k.watch, document.getElementById('knob-watch').value], at: k.at, steps: k.steps,
    });
  }, { ids, refs, AT });

  // Every call starts runs that end later: wait for the amounts themselves, then see that nothing else moved.
  const reaches = async (name, { depot, store, flow, main = null }) => {
    const want = JSON.stringify({
      before: [[25 * AT, 25 * STEPS], [0, 0]], after: [depot, store].map(n => [n * AT, n * STEPS]), flow: [20, flow],
      said: `Step ${AT}: 20 → ${flow === 'absent' ? 'no wire' : flow}`,
      side: 9, main, watch: [ids.depot, ids.depot], at: AT, steps: STEPS,
    });
    let now = await read();
    for (let i = 0; i < 100 && now !== want; i++) { await page.waitForTimeout(50); now = await read(); }
    assert(now === want, `routing, ${name}: got ${now}, expected ${want}`);
    assert(await untouched() === model, `routing, ${name}: the model or the live run changed`);
  };
  const patch = to => page.evaluate(async ([id, to]) => { await window.app._patchRoute(id, to); }, [ids.main, to]);
  const undo = () => page.click('#knob-undo', { timeout: 5000 });
  const stage = async (ref, value) => {
    await page.selectOption('#field-any', ref);
    await page.fill('#knob-value', String(value));
    await page.press('#knob-value', 'Enter');
  };

  assert(await page.evaluate(() => document.body.classList.contains('workspace')), 'routing: the wide workspace did not open');
  const model = await untouched();
  await page.fill('#knob-steps', String(STEPS));
  await page.press('#knob-steps', 'Enter');
  await page.click('#knob-flow-on');
  await page.selectOption('#knob-wire', ids.main);
  await page.waitForFunction(n => window.app._knob.after?.last === n, STEPS);
  await page.evaluate(n => window.app._stayAt(n), AT);
  await stage(refs.side, 9);

  const wired = { depot: 29, store: 0, flow: 20 }, redirected = { depot: 9, store: 20, flow: 20 }, cut = { depot: 9, store: 0, flow: 'absent' };
  await reaches('staged', wired);

  // Each route is one undo, and undo leaves the staged number alone.
  await patch(ids.store); await reaches('redirected', redirected);
  await undo(); await reaches('redirect undone', wired);
  await patch(ids.store); await reaches('redirected again', redirected);
  await patch(null); await reaches('cut', cut);
  await undo(); await reaches('cut undone', redirected);
  await patch(null); await reaches('cut again', cut);
  await patch(ids.depot); await reaches('restored', wired);
  await undo(); await reaches('restore undone', cut);
  await patch(ids.depot); await reaches('restored again', wired);

  // A wire that carries nothing is still there. Cutting it, with its own number staged, takes the flow away and keeps the number.
  const zero = { depot: 9, store: 0, flow: 0, main: 0 }, zeroCut = { ...zero, flow: 'absent' };
  await stage(refs.main, 0); await reaches('zero', zero);
  await patch(null); await reaches('zero, cut', zeroCut);
  await undo(); await reaches('zero, cut undone', zero);
  await patch(null); await reaches('zero, cut again', zeroCut);
  assert(await page.isHidden('#knob-next-flow'));
  await patch(ids.depot); await reaches('zero, restored', zero);

  // The main wire normally moves 20 every step. At interval 3 it matches only on 1,4,7,...
  await stage(refs.main,20);
  await stage(ids.main + ' interval',3);
  await page.waitForFunction(() => {
    const k = app._knob;
    return k.flow?.key === k.flowKey && k.flow.split === 2;
  });
  await page.click('#knob-first');
  assert.equal(await page.textContent('#knob-next-flow'),'Match: 4');
  await page.press('#knob-next-flow','Enter');
  assert.equal(await page.evaluate(() => app._knob.at),4);
  assert.equal(await page.textContent('#knob-next-flow'),'Split: 5');
  await page.click('#knob-next-flow');
  assert.equal(await page.evaluate(() => app._knob.at),5);
  for (const step of [4,2,AT]) {
    await page.click('#knob-back');
    assert.equal(await page.evaluate(() => app._knob.at),step);
  }
  assert.equal(await untouched(),model);

  // Walk a fork without turning a new knob. Parallel links remain distinct;
  // the staged topology determines which neighbors appear.
  const graph=await page.evaluate(()=>{
    const a=app,d=a.diagram;
    a._closeKnob();a._clearAll();
    d.loadJSON(dslParse('economy v1\nsource Mine\npool Depot\npool Shop\npool Port\nMine -> Depot : 9\nDepot -> Shop : 2\nDepot -> Shop : 3\nDepot -> Port : 1'));
    a._resetHistory();a.engine.reset();a.renderer.render();
    const [feed,small,large,ship]=[...d.connections.keys()];
    const port=[...d.nodes.values()].find(n=>n.label==='Port').id;
    a._knobWatch=port;
    a._openKnob(feed);
    if(!a._flowOn())document.getElementById('knob-flow-on').click();
    return {feed,small,large,ship,port};
  });
  const measured = id=>page.waitForFunction(id=>{
    const k=app._knob;
    return k.flow?.wire===id && k.flow.key===k.flowKey && app._played();
  },id);
  const labelList=()=>page.locator('#flow-out button').allTextContents();
  const state=()=>page.evaluate(()=>{
    const k=app._knob;
    return [k.id,k.watch,k.at,k.value,[...k.tried],k.past.length];
  });
  await measured(graph.feed);
  await stage(graph.feed+' rate',8);await measured(graph.feed);
  await page.evaluate(()=>app._stayAt(9));
  const prior=await state(), original=await untouched();
  assert.deepEqual(await labelList(),['Shop','Shop (2)','Port']);
  assert.ok(await page.isHidden('#flow-in'));
  const chartOffset = () => page.evaluate(()=>{
    const top=id=>document.getElementById(id).getBoundingClientRect().top;
    return top('knob-flow-chart')-top('knob-wire');
  });
  const offset=await chartOffset();
  await page.press('#flow-out button:nth-of-type(2)','Enter');
  await measured(graph.large);
  // Independent DOMRect subtractions in Firefox may differ by a fraction of a layout unit.
  assert.ok(Math.abs(await chartOffset() - offset) < 0.001, "Flow chart moved when switching wires");
  assert.equal(await page.evaluate(()=>document.activeElement.id),'knob-flow-chart');
  assert.deepEqual(await state(),prior);
  assert.equal(await page.textContent('#flow-in button'),'Mine');
  assert.ok(await page.isHidden('#flow-out'));
  await page.click('#flow-in button');await measured(graph.feed);
  for(const id of [graph.large,graph.feed]){
    await page.click('#knob-back');await measured(id);
    assert.deepEqual(await state(),prior);
  }
  assert.ok(await page.isDisabled('#knob-back'));
  await page.setViewportSize({width:390,height:740});
  await page.waitForFunction(()=>!app._wide);
  await page.focus('#flow-out button:first-of-type');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(()=>{
    const row=document.getElementById('flow-out'), last=row.lastElementChild, box=row.getBoundingClientRect();
    const b=last.getBoundingClientRect(), panel=document.getElementById('knob');
    return document.activeElement===last && b.right<=box.right+1 && b.left>=box.left-1 &&
      b.height<=row.clientHeight+1 && panel.scrollWidth<=panel.clientWidth+1;
  }),'last branch is reachable by Tab without scrolling the panel sideways');
  await page.setViewportSize({width:1280,height:720});
  await page.waitForFunction(()=>app._wide);
  await page.evaluate(({small,large,port})=>{
    app._patchRoute(small,null);
    app._patchRoute(large,port);
  },graph);
  await measured(graph.feed);
  assert.deepEqual(await labelList(),['Port (redirected)','Port (2)']);
  await page.selectOption('#knob-wire',graph.small);await measured(graph.small);
  assert.ok(await page.isHidden('#flow-neighbors'));
  assert.equal(await untouched(),original);
};
