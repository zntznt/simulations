'use strict';

// Exercise the actual entry path. No injected diagram, compact preference or edited model.
module.exports = async function checkRecovery(page, assert) {
  const ready=()=>page.waitForFunction(()=>app._played());
  const current=()=>page.evaluate(()=>{
    const k=app._knob, name=id=>app.diagram.nodes.get(id)?.label;
    return [name(k.id),k.key,name(k.watch),k.value];
  });
  const clickNode=async label=>{
    const pt=await page.evaluate(label=>{
      const n=[...app.diagram.nodes.values()].find(n=>n.label===label);
      const r=app.renderer, rect=r.svg.getBoundingClientRect();
      return [n.x*r._scale+r._panX+rect.left,n.y*r._scale+r._panY+rect.top];
    },label);
    await page.mouse.click(...pt);
  };
  const model=()=>page.evaluate(()=>JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),app._undoStack]));
  assert.equal(await page.evaluate(()=>app.diagram.nodes.size),0);
  await page.click('#field-entry');
  await page.getByRole('button',{name:'Load Megafactory Line',exact:true}).click();
  await page.click('#guard-confirm');
  const before=await model();
  await page.click('#field-entry');await ready();
  assert.equal(await page.getAttribute('#field-entry','aria-pressed'),'true');
  await page.click('#btn-fit');
  await clickNode('Wire Drawer');await page.click('#knob-take');await ready();
  await page.click('#field-keys [data-key=inputAmount]');await ready();
  if(await page.getAttribute('#field-pin','aria-pressed')==='false') await page.click('#field-pin');
  await clickNode('Circuit Lab');await ready();
  assert.equal((await current())[2],'Circuit Lab');
  await page.click('#knob-take');await ready();
  await page.click('#field-keys [data-key=inputAmount]');await ready();
  await clickNode('Shipping');await ready();
  assert.deepEqual((await current()).slice(0,3),['Circuit Lab','inputAmount','Shipping']);
  if(await page.getAttribute('#field-pin','aria-pressed')==='false') await page.click('#field-pin');
  await ready();
  const turn=async n=>{
    await page.fill('#knob-value',String(n));await page.press('#knob-value','Enter');await ready();
    assert.equal((await current())[3],n);
  };
  const meter=page.locator('#knob-held-list li').filter({hasText:'Wire Drawer'}).first();
  const reading=async()=>{
    await page.waitForFunction(()=>app._played() && !document.querySelector('#knob-held-list .knob-meter.waiting'));
    return meter.locator('.knob-meter').innerText();
  };
  const start=await reading();
  await turn(9);
  const changed=await reading();
  assert.notEqual(changed,start);
  assert.ok(!await meter.evaluate(li=>li.classList.contains('turned')));
  await page.click('#field-modes [data-mode=onset]');
  await clickNode('Gears');
  assert.equal((await current())[2],'Gears');
  await page.click('#field-first');
  await page.selectOption('#knob-count','step');
  const view=async()=>page.evaluate(()=>[app._knob.at,app._fieldMode,app._marksOn(),app._counted(),
    ...['field-ref','field-trial','field-delta'].map(id=>document.getElementById(id).textContent)]);
  const saved=await view(), savedMeter=await reading();
  assert.notEqual(saved[6],'Δ 0');
  await page.click('#knob-capture');
  await page.click('#field-modes [data-mode=time]');
  await page.selectOption('#knob-count','end');
  await page.click('#knob-marks');
  await clickNode('Shipping');
  await turn(11);
  const away=await view();
  await page.click('#knob-stops .kept');await ready();
  assert.deepEqual(await view(),saved);
  assert.equal((await current())[2],'Gears');
  assert.equal(await reading(),savedMeter);
  assert.equal(await model(),before);
  assert.ok(await meter.locator('.knob-meter > span:last-child').evaluate(el=>el.scrollWidth <= el.clientWidth));
  assert.equal(await page.evaluate(()=>app._overlay.marks.get(app._knob.watch).label.textContent),String(saved[0]));
  await page.click('#knob-undo');await ready();
  assert.deepEqual(await view(),away);
  assert.equal((await current())[2],'Shipping');
  assert.equal(await model(),before);

  // Set both axes from the queue itself; switching the listener leaves them staged.
  await clickNode('Assembly Station');
  await page.click('#knob-take'); await ready();
  await page.click('#field-keys [data-key=processTime]'); await ready(); await turn(4);
  await page.click('#field-keys [data-key=servers]'); await ready();
  await clickNode('Shipping'); await ready();
  assert.deepEqual((await current()).slice(0,3), ['Assembly Station','servers','Shipping']);
  await turn(3);
  await page.click('#knob-map-on');
  await page.waitForFunction(() => app._knob.two && app._played());
  assert.equal(await page.evaluate(() => app._knob.two.key), 'processTime');
  await page.fill('#knob-value2', '5'); await page.press('#knob-value2', 'Enter'); await ready();
  const axes = () => page.evaluate(() => [app._knob.value, app._knob.two.value]);
  assert.deepEqual(await axes(), [3,5]);
  await page.click('#knob-capture');
  await turn(2);
  await page.locator('#knob-stops .kept[aria-label*=Servers]').click(); await ready();
  assert.deepEqual(await axes(), [3,5]);
  await page.click('#knob-undo'); await ready();
  assert.deepEqual(await axes(), [2,5]);
  assert.equal(await model(),before);

  await page.click('#knob-map-on'); await ready();
  for (const key of ['maxLine', 'patience']) {
    const button = page.locator('#field-keys [data-key=' + key + ']');
    await button.click(); await ready();
    assert.match(await button.textContent(), /no limit/);
    assert.equal(await page.getAttribute('#knob-range','aria-valuetext'), 'No limit');
    await turn(2);
    assert.equal(await page.getAttribute('#knob-range','aria-valuetext'), null);
    await turn(0);
    assert.equal(await page.evaluate(key => app._knob.tried.has(app._knob.id+' '+key),key), false);
  }
  await page.click('#field-keys [data-key=servers]'); await ready();
  assert.equal(await page.getAttribute('#knob-value', 'aria-description'), null);
  assert.equal(await model(), before);

  // Pair cadence with transit time, keeping the live diagram untouched.
  await page.selectOption('#field-any',{label:'Copper Belt, Delay steps'}); await ready();
  await turn(7);
  const intervalRef = await page.evaluate(() => [...app._knob.all].find(([,x]) => x.key === 'interval')?.[0]);
  assert.ok(intervalRef);
  await page.selectOption('#field-any',intervalRef); await ready();
  await page.fill('#knob-value','2.8'); await page.press('#knob-value','Enter'); await ready();
  assert.equal((await current())[3],3);
  await page.click('#knob-map-on');
  await page.waitForFunction(() => app._knob.two && app._played());
  assert.deepEqual(await page.evaluate(() => [app._knob.key,app._knob.two.key]), ['interval','delay']);
  assert.deepEqual(await axes(),[3,7]);
  assert.equal(await model(),before);

  // Long and mixed-direction names may be clipped, never the step or its reading.
  const report = await page.evaluate(()=>{
    const a=app, k=a._knob, node=a.diagram.nodes.get(k.watch), original=node.label;
    const name='+Gold (2) · مستودع · International finished goods courier and customs desk';
    try {
      node.label=name;
      a._stayAt(11);
      a._drawKnob();
      a._capture();
      const stop=document.querySelector('#knob-stops .kept[aria-current=true]');
      const head=document.querySelector('#knob-said b'), value=head.querySelector('.reading-values');
      const box=head.getBoundingClientRect(), numbers=value.getBoundingClientRect();
      return {name, chart:head.textContent, full:stop.getAttribute('aria-label'), number:stop.textContent,
        label:stop.dataset.name, values:stop.dataset.values, reading:stop.dataset.reading,
        fits:numbers.width>0 && numbers.right<=box.right+1 && numbers.left>=box.left-1,
        shown:getComputedStyle(stop,'::after').content!=='none' && stop.scrollWidth<=stop.clientWidth+1};
    } finally { node.label=original; }
  });
  assert.ok(report.chart.startsWith(report.name) && report.full.includes(report.name));
  assert.match(report.number,/^\d+$/);
  assert.equal(report.label,report.name);
  assert.match(report.values,/ · t11$/);
  assert.equal(report.reading,report.name+' '+report.values);
  assert.ok(report.fits && report.shown, JSON.stringify(report));
  assert.equal(await model(),before);
};
