// Fresh editor. Exercise the actual session, not two simulated independent histories.
module.exports = async function checkComparison(page, assert) {
  const result = await page.evaluate(async () => {
    app._demoSupplyChain();
    app.diagram.seed = 'left';
    app.engine.reset();
    app.engine.doStep();
    const live = () => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]);
    const before = live();
    // Same IDs on purpose. The Library copy starts with a longer delay.
    const data = structuredClone(app.diagram.toJSON());
    data.seed = 'right';
    data.nodes.find(n => n.label === 'Shipping').delay = 6;
    const entry = { name: 'Other', data };
    const s = app._comparisonWith(entry);
    const foreign = app._comparisonWith({ name: 'Legacy', json: JSON.stringify(data) });
    data.nodes.length = 0;
    const pick = (session, side, value, at = 4, steps = 20) => {
      const source = session.source(side);
      return { control: source.controls.find(k => k.key === 'delay'),
        listener: source.listeners.find(n => n.label === 'Market'), value, steps, at };
    };
    const input = (i, v) => pick(s, i, v);
    const check = (v, msg) => { if (!v) throw Error(msg); };
    const reject = async (fn, message) => {
      try { await fn(); } catch (e) { if (e.message.includes(message)) return; throw e; }
      throw Error('Expected failure: ' + message);
    };
    check(!readingTransitions([0,1,2], [0,1]).length, 'equal prefix is not a split');
    const interrupted = readingTransitions([1,0,0,1,0],[0,NaN,0,0,0]);
    check(interrupted.map(e => e.kind + e.first).join() === 'Split0,Split3,Return4', 'missing step is not a return');
    const first = await s.preview(input(0, 3), input(1, 6));
    const kept = s.keep();
    check(first === kept && Object.isFrozen(kept[0].trial), 'mutable capture');
    // Agreement at the cursor cannot stand in for the complete Fieldwork trace.
    const wrong = [...first[0].trial];
    wrong[wrong.length - 1]++;
    for (const trial of [wrong, wrong.slice(0, -1)]) {
      await reject(() => s.preview(input(0, 3), input(1, 8),
        { baseline: first[0].baseline, trial }), 'readings differ');
      check(s.current === first && !s.busy, 'failed handoff changed a completed pair');
    }
    const other = await foreign.preview(pick(foreign, 0, 4), pick(foreign, 1, 6));
    foreign.keep();
    await reject(() => s.recall(other), 'unavailable');
    await reject(() => s.preview(input(0, 5), input(0, 3)), 'another revision');
    check(s.current === first && !s.canUndo, 'partial restore');
    const mixed = await s.preview(input(0, 6), input(1, 6));
    check(mixed[1].trial === first[1].trial, 'untouched reading replaced');
    const right = pick(s, 1, 3, 8, 12);
    const second = await s.preview(input(0, 6), right);
    const stale = s.preview(input(0, 7), input(1, 8));
    const latest = s.preview(input(0, 3), input(1, 6));
    check(await stale === null && await latest === s.current, 'stale update');
    await s.preview(input(0, 6), right);
    const stable = s.current;
    const pending = s.preview(input(0, 7), input(1, 7));
    check(s.current === stable && s.busy, 'pending replaced readings');
    s.cancel();
    check(await pending === null && s.current === stable, 'cancel');
    const original = traceRun;
    let failed = false;
    try {
      traceRun = function* (base, ...args) {
        if (base.seed === 'right') { failed = true; throw Error('right run failed'); }
        return yield* original(base, ...args);
      };
      await reject(() => s.preview(input(0, 5), input(1, 7)), 'right run failed');
    } finally { traceRun = original; }
    check(failed && !s.busy && s.current === stable, 'failed second run replaced pair');
    const racing = s.preview(input(0, 8), input(1, 4));
    check(s.recall(kept) === first && await racing === null && s.current === first, 'recall race');
    check(s.undoRecall() === stable && !s.canUndo, 'undo');
    const closing = s.preview(input(0, 4), input(1, 5));
    s.close();
    check(await closing === null && !s.current, 'published after close');
    await reject(() => s.recall(kept), 'unavailable');
    foreign.close();
    check(live() === before, 'live model changed');
    return [first.map(x => x.baseline.at(-1)), second.map(x => [x.first, x.at, x.trial.at(-1)])];
  });
  assert.deepEqual(result, [[14, 11], [[7, 4, 11], [7, 8, 6]]]);
};
