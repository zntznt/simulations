const { timingPair } = require('./check-linked.cjs');

module.exports = async function checkEvidence(page, assert) {
  const { field, side, ready, dia, turn, steps } = await timingPair(page, assert);
  const saved = page.locator('[data-pair]');
  const live = () => page.evaluate(() => JSON.stringify([app.diagram.toJSON(), app.engine.captureState(), app._undoStack]));
  const original = await live();
  await steps(0,5);
  await dia('keep').click();
  const height = await page.locator('.dia-head').evaluate(el => el.clientHeight);
  await side(0).locator('[data-pick=listener]').click();
  await field(0,'find').fill('Ore');
  await field(0,'choices').locator('button').first().click();
  await ready();
  await dia('keep').click();
  await turn(0,'3');
  await dia('keep').click();
  const readings = await saved.allInnerTexts();
  assert.equal(new Set(readings.map(s => s.replace(/^#\d+ /,''))).size, 3, 'same cursor, distinct histories');
  assert.match(readings[0], /0→0 @0\s*Split 7/);
  assert.match(readings[1], /0→0 @0\s*Match to 50/);
  assert.match(readings[2], /0→0 @0\s*Reset/);
  assert.match(await saved.first().getAttribute('aria-label'), /Shipping.*3 → 6.*Market.*step 0.*split.*7/i);
  assert.equal(await page.locator('.dia-head').evaluate(el => el.clientHeight), height);
  for (let i=0; i<3; i++) {
    await saved.nth(i).press('Enter');
    assert.equal(await field(0,'value').inputValue(), i === 2 ? '3' : '6');
    assert.equal(await field(0,'listener-label').innerText(), i === 0 ? 'Market' : 'Ore');
  }
  await dia('undo').click();
  assert.equal(await field(0,'value').inputValue(), '6');
  await page.setViewportSize({width:390,height:844});
  await saved.first().click();
  assert.equal(await field(0,'listener-label').innerText(),'Market');
  assert.deepEqual(await saved.allInnerTexts(), readings);
  assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth+1));
  const cues = await page.evaluate(() => {
    const [side] = app._comparisonView.session.current;
    const cue = (trial, at = 0, first = null) => ComparisonView.keptReading({
      ...side, baseline: [0,1,2], steps: 2, trial, at, first
    }).cue;
    return [cue([]), cue([0,1]), cue([0,1],2), cue([0,NaN,2]), cue([0,,2]), cue([0,2,2],2,1), cue([0,2,2],1,1)];
  });
  assert.deepEqual(cues,['No samples','Partial to 1','Through 1','Incomplete','Incomplete','Split 1','']);
  // A long source name may truncate, never the evidence inside the scrollable strip.
  const name = await saved.first().locator('b').textContent();
  await saved.first().locator('b').evaluate(el => { el.textContent = 'Long name '.repeat(20); });
  assert.ok(await saved.first().evaluate(el => {
    const chip = el.getBoundingClientRect(), cue = el.querySelector('small').getBoundingClientRect();
    return cue.width > 0 && cue.left >= chip.left && cue.right <= chip.right;
  }));
  await page.setViewportSize({width:1280,height:720});
  await saved.first().locator('b').evaluate((el, text) => { el.textContent = text; }, name);
  await turn(0,'8');
  await dia('keep').click();
  const labels = await saved.allInnerTexts();
  assert.match(labels[3], /Split 7/);
  assert.equal(await page.locator('.dia-head').evaluate(el => el.clientHeight), height);
  assert.match(labels[0], /3→6/);
  assert.match(labels[3], /3→8/);
  assert.equal(labels[1], readings[1]);
  await saved.first().press('Enter');
  assert.equal(await field(0,'value').inputValue(),'6');
  await dia('undo').click();
  assert.equal(await field(0,'value').inputValue(),'8');
  await page.setViewportSize({width:390,height:844});
  await turn(0,'9');
  await dia('keep').click();
  assert.match(await saved.last().innerText(), /Delay steps 3→9/);
  assert.deepEqual((await saved.allInnerTexts()).slice(0,4), labels);
  assert.ok(await page.locator('#diagrams').evaluate(el => el.scrollWidth <= el.clientWidth+1));
  // Different outcomes at the same cursors still need their settings.
  await page.setViewportSize({width:1280,height:720});
  await saved.first().click();
  await turn(0,'4');
  await steps(9,5);
  await dia('keep').click();
  await side(0).locator('[data-pick=setting]').click();
  await field(0,'find').fill('Consumes');
  await field(0,'choices').locator('button').first().click();
  await ready();
  await turn(0,'4');
  await steps(9,5);
  await dia('keep').click();
  assert.match(await saved.nth(5).innerText(), /Shipping Delay steps 3→4 · 3→2 @9/);
  assert.match(await saved.nth(6).innerText(), /Smelter Consumes 2→4 · 3→1 @9/);
  await page.setViewportSize({width:390,height:844});
  await saved.nth(5).press('Enter');
  assert.equal(await field(0,'tried').innerText(),'2');
  await dia('undo').click();
  assert.equal(await field(0,'tried').innerText(),'1');
  // Overlay is a local view, not a recall. Start away from the first split.
  const overlay = saved.nth(5).locator('..').locator('[data-overlay]');
  await steps(0,5);
  await overlay.press('Enter');
  assert.equal(await field(0,'kept-values').innerText(),'#6 0 · Tried 0');
  assert.equal(await field(0,'kept-jump').innerText(),'Trials split 9');
  assert.equal(await field(0,'first').innerText(),'First Δ 7');
  assert.ok(await field(1,'overlay').isHidden());
  await field(0,'kept-jump').click();
  assert.equal(await field(0,'kept-values').innerText(),'#6 2 · Tried 1');
  assert.equal(await field(1,'step').inputValue(),'5');
  assert.equal(await page.locator('.dia-kept-line').count(),1);
  assert.ok(await page.locator('#diagrams').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.setViewportSize({width:1280,height:720});
  await field(0,'step').press('ArrowLeft');
  assert.equal(await field(0,'kept-values').innerText(),'#6 1 · Tried 1');
  const pick=side(0).locator('[data-pick=listener]'), count=field(0,'differ-count');
  await page.waitForFunction(()=>document.querySelector('[data-dia=differ-count]').textContent==='1 differs');
  await pick.press('Enter');
  const options=field(0,'choices').locator('button');
  assert.equal(await options.first().getAttribute('aria-label'),'Shipping, step 8, #6 4, Tried 1');
  assert.deepEqual(await options.locator('small').allTextContents(),
    ['Now 4 / 1','Earlier · 3','Earlier · 3','Same so far','Same so far']);
  await field(0,'find').fill('Market');
  assert.equal(await options.first().getAttribute('data-difference'),'same');
  await field(0,'find').press('Escape');
  const scan=await page.evaluateHandle(()=>app._comparisonView.overlay.scan);
  await field(0,'step').press('ArrowRight');
  assert.equal(await count.textContent(),'4 differ');
  await field(0,'step').press('ArrowLeft');
  assert.equal(await count.textContent(),'1 differs');
  assert.ok(await scan.evaluate(x=>x===app._comparisonView.overlay.scan));
  assert.deepEqual(await page.evaluate(()=>{
    const state=(a,b,t)=>ComparisonSession.readingState(ComparisonSession.readingHistory(a,b),t);
    return [state([0],[0,0],1),state([0,1],[0,0],0),state([0,NaN,0],[0,1,0],2),
      state([1,2],[0,2],1),state([0],[1],0)];
  }),['missing','same','partial','earlier','now']);
  const listen = async label => {
    await side(0).locator('[data-pick=listener]').click();
    await field(0,'find').fill(label);
    await field(0,'choices').locator('button').first().press('Enter');
    await ready();
  };
  // A cancelled or mismatching replay cannot populate the discovery list.
  assert.ok(await page.evaluate(async()=>{
    const {session,overlay}=app._comparisonView, {side,kept}=overlay;
    if (await session.overlayReadings(side,kept,()=>true) !== null) return false;
    try {
      await session.overlayReadings(side,{...kept,trial:[]},()=>false);
    } catch (error) { return error.message==='Trial changed'; }
    return false;
  }));
  const keptLabels = await saved.allInnerTexts();
  assert.ok(await page.evaluate(async () => {
    const view = app._comparisonView, session = view.session, original = session.current;
    const listener = session.source(0).listeners.find(x=>x.label==='Shipping');
    const pending = session.followOverlay(view.overlay.stop,0,listener);
    session.cancel();
    return await pending === null && session.current === original;
  }));
  // Choose the differing reading without searching for its name.
  await pick.click();
  await options.first().press('Enter');
  await ready();
  assert.equal(await field(0,'listener-label').innerText(),'Shipping');
  assert.ok(await scan.evaluate(x=>x===app._comparisonView.overlay.scan));
  assert.equal(await field(0,'kept-values').innerText(),'#6 4 · Tried 1');
  assert.equal(await field(0,'kept-jump').innerText(),'Trials split 4');
  await field(0,'kept-jump').click();
  assert.equal(await field(0,'kept-values').innerText(),'#6 1 · Tried 0');
  await page.setViewportSize({width:390,height:844});
  await listen('Ore');
  assert.equal(await field(0,'listen-back').getAttribute('aria-label'),'Back to Market');
  await field(1,'step').press('ArrowRight');
  await field(0,'listen-back').press('Enter');
  assert.equal(await field(0,'listener-label').innerText(),'Market');
  assert.equal(await field(0,'step').inputValue(),'8');
  assert.equal(await field(1,'step').inputValue(),'6');
  assert.equal(await field(0,'kept-values').innerText(),'#6 1 · Tried 1');
  assert.deepEqual(await saved.allInnerTexts(),keptLabels);
  await page.setViewportSize({width:1280,height:720});
  await field(0,'kept-close').press('Enter');
  assert.equal(await field(0,'step').inputValue(),'8');
  assert.equal(await page.locator('.dia-kept-line').count(),0);
  assert.ok(await count.isHidden());
  await overlay.click();
  await turn(1,'6');
  assert.ok(await field(0,'overlay').isHidden());
  assert.ok(await overlay.isHidden());
  // The right-hand trial can be overlaid in turn, without crossing sides.
  const other=saved.nth(6).locator('..').locator('[data-overlay]');
  await other.click();
  assert.ok(await field(1,'overlay').isVisible());
  await dia('link').click();
  await dia('hold').focus();
  await page.keyboard.down('Space');
  assert.ok(await field(1,'overlay').isHidden());
  await page.keyboard.up('Space');
  assert.ok(await field(1,'overlay').isVisible());
  await side(1).locator('[data-pick=listener]').click();
  await field(1,'find').fill('Turned away');
  await field(1,'choices').locator('button').first().click();
  await ready();
  assert.ok(await field(1,'overlay').isVisible());
  assert.equal(await field(1,'listen-back').getAttribute('aria-label'),'Back to Served');
  await field(1,'listen-back').click();
  assert.ok(await dia('hold').isVisible());
  await field(1,'step').press('Escape');
  assert.ok(await field(1,'overlay').isHidden());
  assert.deepEqual(await page.evaluate(()=>{
    const diff=ComparisonView.overlayDifference, side=ComparisonView.overlaySide;
    const p=app._comparisonView.session.current, x=p[0];
    const which=change=>side(p,[{...x,value:8,...change},p[1]]);
    return [diff([], [1]),diff([0,2],[0]),diff([1,NaN,2],[1,3,4]),diff([1],[0]),
      which({listener:{...x.listener}}),which({steps:x.steps-1}),which({})];
  }),[{last:-1},{last:0},{last:0},{first:0},null,null,0]);
  // Service times 1 and 3: all four readings coincide at 18, even
  // though the queue and completions differed at 4. Start on neither.
  await dia('unlink').click();
  const listener=side(1).locator('[data-pick=listener]');
  await listener.click();
  await field(1,'find').fill('Gave up');
  await field(1,'choices').locator('button').first().click();
  await ready();
  await turn(1,'1');
  await dia('keep').click();
  await turn(1,'3');
  await steps(7,5);
  await saved.last().locator('..').locator('[data-overlay]').click();
  await page.waitForFunction(()=>app._comparisonView.overlay?.scan?.rows);
  const history=field(1,'differ-count'), jump=field(1,'kept-jump');
  const meet=field(1,'meet'), marks=side(1).locator('.dia-meetings i:not([data-gap])');
  assert.equal(await marks.count(),2);
  assert.equal(await meet.innerText(),'Nodes match › 18');
  await meet.press('Enter');
  assert.equal(await field(1,'step').inputValue(),'18');
  assert.equal(await meet.innerText(),'Nodes match › 30');
  const movement=field(1,'movement');
  assert.equal(await movement.textContent(),'Moved Service Desk → Served #8 0 / Tried 1');
  assert.ok(await field(0,'movement').isHidden());
  await field(1,'step').press('ArrowRight');
  assert.match(await movement.innerText(),/#8 1\s*\/\s*Tried 0/);
  await field(1,'step').press('ArrowLeft');
  await meet.click();
  assert.equal(await field(1,'step').inputValue(),'30');
  assert.equal(await jump.innerText(),'Back to 5');
  await jump.click();
  assert.equal(await field(1,'step').inputValue(),'5');
  await marks.first().click();
  assert.equal(await field(1,'step').inputValue(),'18');
  assert.equal(await history.innerText(),'2 earlier');
  assert.match(await history.getAttribute('title'),/0 differ now.*2 differed earlier/);
  await listener.press('Enter');
  const queueChoices=field(1,'choices').locator('button');
  assert.deepEqual(await queueChoices.locator('small').allTextContents(),
    ['Earlier · 4','Earlier · 4','Same so far','Same so far']);
  await queueChoices.first().click();
  await ready();
  assert.equal(await field(1,'tried').innerText(),'2');
  assert.equal(await jump.innerText(),'Trials split 4');
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>!app._wide);
  await jump.waitFor({state:'visible'});
  await jump.press('Enter');
  assert.equal(await jump.innerText(),'Back to 18');
  assert.equal(await field(1,'step').inputValue(),'4');
  assert.equal(await history.innerText(),'2 differ');
  await jump.click();
  assert.equal(await field(1,'step').inputValue(),'18');
  assert.equal(await history.innerText(),'2 earlier');
  assert.equal(await jump.innerText(),'Trials split 4');
  await field(1,'listen-back').click();
  assert.match(await field(1,'listener-label').innerText(),/Gave up/);
  assert.equal(await jump.innerText(),'Back to 5');
  await jump.press('Enter');
  assert.equal(await field(1,'step').inputValue(),'5');
  assert.equal(await field(0,'step').inputValue(),'7');
  await steps(7,0);
  assert.match(await movement.innerText(),/Reset/);
  await steps(7,3);
  assert.equal(await movement.innerText(),'Wire amounts match');
  assert.equal(await history.innerText(),'0 differ');
  await steps(7,19);
  assert.equal(await history.innerText(),'2 differ');
  assert.deepEqual(await page.evaluate(()=>ComparisonSession.meetings(new Map([
    ['a',{a:[0,1,0,0,0,0,1,0,0],b:[0,0,0,0,0,0,0,0,0]}],
    ['b',{a:[0,0,0,0,NaN,0,0,0],b:[0,0,0,0,0,0,0,0,0]}]
  ]),8)),{matches:[{start:2,end:3},{start:7,end:7}],gaps:[{start:4,end:4},{start:8,end:8}]});
  await field(1,'kept-close').click();
  assert.ok(await meet.isHidden());
  assert.ok(await movement.isHidden());
  assert.deepEqual(await page.evaluate(()=>{
    const wires=new Map([['a',{order:0}],['b',{order:1}]]);
    const a=ComparisonSession.wireTotals(wires,[{connId:'b',amount:1},{connId:'b',amount:2},{connId:'state',amount:5}]);
    return ComparisonSession.wireChanges(wires,a,new Map([['a',1]])).map(x=>[x.wire.order,x.kept,x.tried]);
  }),[[0,0,1],[1,3,0]]);
  assert.equal(await marks.count(),0);
  assert.equal(await live(),original);
};
