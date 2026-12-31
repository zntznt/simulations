'use strict';

module.exports = async function checkActivator(page, assert) {
  const results = await page.evaluate(() => {
    const rows = [];
    for (const initial of [false, true]) {
      const d = app.diagram;
      app._clearAll();
      d.loadJSON(dslParse(`economy v1
register Open @ 120,100 = "(step == 1 or step == 2 or step == 4${initial ? ' or step == 0' : ''}) ? 1 : 0"
register Entry @ 360,100 = "Open == 1 and prev(Open, 0) == 0 ? 1 : 0"
register Return @ 600,100 = "Open == 1 and prev(Open, 1) == 0 ? 1 : 0"
source Each @ 120,260
source Once @ 360,260
source Again @ 600,260
pool Count @ 360,430 = 0
Each -> Count : 1
Once -> Count : 1
Again -> Count : 1
Open ~> Each act="== 1"
Entry ~> Once act="== 1"
Return ~> Again act="== 1"
source Spare @ 600,430
Each ~> Spare act="> 0"`));
      app._resetHistory();
      app.engine.reset();
      app.renderer.render();
      const wires = [...d.connections.keys()];
      const run = e => {
        e.doStep();
        return wires.slice(0, 3).map(id => e.history.at(-1).flows.conns[id] || 0).join('');
      };
      const path = [run(app.engine), run(app.engine)];
      const restored = new SimEngine(new Diagram());
      restored.restoreState(app.engine.captureState());
      path.push(run(app.engine), run(app.engine), run(app.engine));
      rows.push({ path, resumed: [run(restored), run(restored), run(restored)] });
      app.editor._select(wires[3], 'conn');
    }
    return rows;
  });
  assert.deepEqual(results[0].path, ['000', '111', '100', '000', '111']);
  assert.deepEqual(results[1].path, ['110', '100', '100', '000', '111']);
  for (const r of results) assert.deepEqual(r.resumed, r.path.slice(2));
  const status = () => page.innerText('#act-status');
  assert.match(await status(), /Step 5 · Open 1 → 0 · Allowing → Blocking/);
  for (const [i, message] of [[0, 'Allowing'], [2, 'Still allowing'], [4, 'Blocking → Allowing']]) {
    await page.evaluate(i => app._scrubTo(i), i);
    assert.ok((await status()).startsWith('Replay ' + i + ' · '));
    assert.ok((await status()).endsWith(message));
  }
  await page.evaluate(() => app._exitScrub());
  assert.match(await status(), /Step 5 .*Allowing → Blocking/);
  await page.evaluate(() => {
    app.editor._select([...app.diagram.connections.keys()].at(-1), 'conn');
    app._scrubTo(2);
  });
  assert.match(await status(), /Each not recorded/);
  await page.evaluate(() => app._exitScrub());
  assert.match(await status(), /Still allowing/);
};
