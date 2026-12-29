'use strict';

module.exports = async function checkPatch(page, assert) {
  const opened = await page.evaluate(async () => {
    const a = window.app;
    if (a.diagram.nodes.size) throw Error('Open in an empty editor');
    a._demoFactory();
    a.diagram.seed = 'perf';
    a._resetHistory();
    a.engine.reset();
    a.renderer.render();
    const id = name => [...a.diagram.nodes.values()].find(n => n.label === name).id;
    const wire = [...a.diagram.connections.values()].find(c=>c.sourceId===id('QC Sorter') && c.targetId===id('Scrap Bin'));
    document.getElementById('knob-steps').value = '80';
    a._knobWatch = id('Shipping');
    a._openKnob(wire.id);
    const k = a._knob;
    k.patchOpen = true;
    k.routeId = wire.id;
    a._patchRoute(wire.id,k.watch);
    const R = a.renderer, rect = R.canvasRect();
    R.zoomTo(Math.min(0.95, rect.width/820, rect.height/470));
    R.setPan(rect.width/2-1150*R._scale,rect.height/2-760*R._scale);
    for(let i=0;i<500;i++){
      if (a._played() && k.after.last === 80 && k.flow?.key===k.flowKey) {
        a._fieldMode='time';
        a._stayAt(k.split);
        return [k.before.values.get(k.watch)[80],k.after.values.get(k.watch)[80],k.split];
      }
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    throw Error('Factory comparison not ready');
  });
  assert.deepEqual(opened,[46,55,21]);
  const model = () => page.evaluate(()=>JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),app._undoStack]));
  const before=await model();
  const ready = () => page.waitForFunction(()=>app._played() && app._knob.flow?.key===app._knob.flowKey);
  const watch = () => page.evaluate(()=>{const k=app._knob;return [k.after.values.get(k.watch)[80],k.flow.to,k.routes.length]});
  await page.waitForFunction(()=>app._knob.routeTable?.runs[1]);
  assert.deepEqual(await page.locator('#patch-options strong').allTextContents(),['46','55','55']);
  assert.deepEqual(await page.locator('#patch-options small').allTextContents(),['9 moved','9 moved','Absent']);
  assert.match(await page.textContent('#patch-match'),/Shipping .*match through step 80/);
  assert.match(await page.textContent('#patch-other'),/Redirect 46 .*Cut 55 .*Step 21: 1 vs 2/);
  await page.click('#patch-other');
  assert.equal(await page.evaluate(()=>app._knob.at),27);
  assert.deepEqual(await watch(),[55,9,1]);
  await page.click('#patch-result');
  const wirePoint = async staged => page.evaluate(staged=>{
    const id = label=>[...app.diagram.nodes.values()].find(n=>n.label===label).id;
    const pass = [...app.diagram.connections.values()].find(c=>c.sourceId===id('QC Sorter') && c.targetId===id('Shipping'));
    const line = staged ? document.querySelector('[data-patch-id]') : app.renderer._connEls.get(pass.id).querySelector('.conn-path');
    const pos = line.getPointAtLength(line.getTotalLength()/2).matrixTransform(line.getScreenCTM());
    const r=app.renderer, n=app.diagram.nodes.get(id('QC Sorter')), rect=r.svg.getBoundingClientRect();
    const centre=[n.x*r._scale+r._panX+rect.left,n.y*r._scale+r._panY+rect.top];
    return {pt:[pos.x,pos.y],clearance:Math.hypot(pos.x-centre[0],pos.y-centre[1]),id:staged?line.dataset.patchId:pass.id};
  },staged);
  const pickWire = async target => {
    await page.mouse.click(...target.pt); await ready();
    assert.equal(await page.evaluate(()=>app._knob.routeId),target.id);
  };
  const pass=await wirePoint(false), redirect=await wirePoint(true);
  assert.ok(Math.abs(pass.pt[1]-redirect.pt[1])>30);
  await pickWire(pass); assert.deepEqual(await watch(),[55,46,1]);
  await pickWire(redirect); assert.deepEqual(await watch(),[55,9,1]);
  assert.equal(await page.locator('[data-patch-id]').count(),1);
  // Flow is ready before the separate route comparisons finish. Only the latter supply the badge.
  await page.waitForFunction(()=>{
    const k=app._knob;
    return k.routeTable?.id===k.routeId && !!k.routeTable?.runs[1];
  });
  const layout = await page.evaluate(()=>{
    const bounds = selector=>document.querySelector(selector).getBoundingClientRect();
    return { chartBottom:bounds('#knob-chart').bottom, badgeBottom:bounds('#patch-badge rect').bottom,
      height:innerHeight, controls:bounds('#patch-actions').top };
  });
  assert.ok(layout.chartBottom <= layout.height && layout.controls > 0);
  // The badge at any zoom: always readable, tied to its wire, and never where a click finds something else.
  const badge = () => page.evaluate(()=>{
    const R=app.renderer, rect=document.querySelector('#patch-badge rect'), r=rect.getBoundingClientRect(), v=R.svg.getBoundingClientRect();
    const lead=document.querySelectorAll('.patch-lead');
    if (!r.width) return {shown:false,lead:lead.length};
    const under=new Set();
    for (let x=0;x<=10;x++) for (let y=0;y<=4;y++) {
      const p=R.svgPoint(r.left+r.width*x/10,r.top+r.height*y/4), hit=R.hitTest(p.x,p.y);
      if (hit && hit.type!=='group') under.add(hit.type);
    }
    for (const e of document.querySelectorAll('#canvas :is(.n-label,.conn-label-bg)')) {
      const b=e.getBoundingClientRect();
      if (b.width && b.left<r.right && b.right>r.left && b.top<r.bottom && b.bottom>r.top) under.add(e.getAttribute('class'));
    }
    const dot=[...lead].at(-1).getBoundingClientRect(), at=R.svgPoint(dot.left+dot.width/2,dot.top+dot.height/2);
    const wire=document.querySelector('[data-patch-id]'), length=wire?.getTotalLength();
    const off=wire && Math.min(...Array.from({length:101},(_,i)=>wire.getPointAtLength(length*i/100)).map(p=>Math.hypot(p.x-at.x,p.y-at.y)))*R._scale;
    // Firefox includes the stroke in the client rect. Check the projected fill
    // size separately; keep using the full client rect for overlap and fit.
    const box=rect.getBBox(), matrix=rect.getScreenCTM();
    const size=[box.width*Math.hypot(matrix.a,matrix.b),box.height*Math.hypot(matrix.c,matrix.d)];
    return {shown:true,lead:lead.length,under:[...under],size:size.map(Math.round),off,
      inside:r.left>=v.left && r.right<=v.right && r.top>=v.top && r.bottom<=v.bottom};
  });
  const view = await page.evaluate(()=>{const r=app.renderer;return [r._panX,r._panY,r._scale];});
  for (const zoom of [.22,.34,.6,.95,1.6]) {
    // Only the view moves: nothing is rendered again.
    await page.evaluate(zoom=>{
      const R=app.renderer, r=R.canvasRect(), n=[...app.diagram.nodes.values()].find(n=>n.label==='Shipping');
      R.zoomTo(zoom); R.setPan(r.width/2-n.x*R._scale,r.height/2-n.y*R._scale);
    },zoom);
    const b=await badge();
    assert.deepEqual([b.shown,b.lead,b.inside,b.size,b.under],[true,2,true,[106,26],[]],'badge at '+zoom);
    assert.ok(b.off<4,'badge line ends '+b.off+' px from its wire at '+zoom);
  }
  // Its wire out of sight: no badge, and the step is in the panel.
  await page.evaluate(()=>app.renderer.setPan(9000,9000));
  assert.deepEqual(await badge(),{shown:false,lead:0});
  assert.ok(await page.isVisible('#patch-transfer'));
  await page.evaluate(([x,y,s])=>{const r=app.renderer;r.zoomTo(s);r.setPan(x,y);},view);
  await page.click('#patch-badge rect');
  assert.equal(await page.evaluate(()=>app._knob.at),27);
  await page.focus('#patch-transfer');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>app._knob.at),41);
  await page.click('#patch-result');
  assert.ok(await page.isDisabled('#knob-apply'));
  await page.click('#knob-capture');
  await page.click('#patch-cut'); await ready();
  assert.deepEqual(await watch(),[55,null,1]);
  assert.equal(await page.locator('[data-patch-id]').count(),0);
  assert.match(await page.textContent('#patch-transfer'),/Original/);
  await page.click('#patch-transfer');
  assert.equal(await page.evaluate(()=>app._knob.at),27);
  await page.click('#patch-result');
  await page.click('#patch-alternate'); await ready();
  assert.deepEqual(await watch(),[55,9,1]);
  await page.click('#patch-cut'); await ready();
  await page.click('#patch-restore'); await ready();
  assert.equal((await watch())[0],46);
  const originalWire = await page.evaluate(()=>app._knob.routeId);
  await page.click('#patch-next'); await ready();
  const otherWire = await page.evaluate(()=>app._knob.routeId);
  assert.notEqual(otherWire,originalWire);
  await page.click('#patch-toggle');
  await page.click('#knob-stops .kept');await ready();
  const context = () => page.evaluate(()=>[app._knob.patchOpen,app._knob.routeId,app._knob.at,app._fieldMode]);
  assert.deepEqual(await context(),[true,originalWire,21,'time']);
  await page.click('#knob-undo');
  assert.deepEqual((await context()).slice(0,2),[false,otherWire]);
  await page.click('#knob-stops .kept');await ready();
  assert.equal((await watch())[0],55);
  await page.click('#patch-clear'); await ready();
  await page.focus('#patch-redirect'); await page.keyboard.press('Enter');
  const focusId=()=>page.evaluate(()=>document.activeElement.id);
  assert.equal(await focusId(),'patch-next');
  assert.equal(await page.getAttribute('#patch-next','aria-label'),'Next destination');
  await page.keyboard.press('Escape'); assert.equal(await focusId(),'patch-redirect');
  await page.click('#patch-redirect');
  const clickNode=async label=>{
    const pt=await page.evaluate(label=>{
      const n=[...app.diagram.nodes.values()].find(x=>x.label===label), r=app.renderer, rect=r.svg.getBoundingClientRect();
      return [n.x*r._scale+r._panX+rect.left,n.y*r._scale+r._panY+rect.top];
    },label);
    await page.mouse.click(...pt);
  };
  await clickNode('Shipping');await ready();assert.equal((await watch())[0],55);
  await page.click('#patch-clear');await ready();
  await page.click('#patch-add');await clickNode('Warehouse');await clickNode('Shipping');await ready();
  assert.equal((await watch())[0],52);
  const added=await wirePoint(true);
  assert.ok(added.clearance>45);
  await pickWire(pass); await pickWire(added);
  assert.match(await page.textContent('#patch-name'),/Warehouse → Shipping/);
  assert.equal(await model(),before);
  await page.click('#patch-remove'); await ready();
  await page.waitForFunction(()=>{const k=app._knob;return k.flow?.wire===k.routeId && k.routeTable?.id===k.routeId && k.routeTable?.runs[0]});
  assert.doesNotMatch(await page.textContent('#patch-moved'),/Measuring/);
  assert.equal((await watch())[0],46);
  await page.click('#knob-undo');await ready();
  assert.equal((await watch())[0],52);
  await page.click('#knob-undo');await ready();
  assert.equal((await watch())[0],46);
  // A staged route is neither live history nor the starting model of a batch.
  await page.click('#knob-stops .kept'); await ready();
  await page.click('#patch-transfer');
  const experiment = () => page.evaluate(()=>{
    const a=window.app,k=a._knob;
    return [k.routeId,k.routeKey,k.watch,k.at,k.after.values.get(k.watch)[80],a._fieldMode,
      a.renderer._scale,a.renderer._panX,a.renderer._panY];
  });
  const saved=await experiment();
  assert.equal(saved[3],27);
  const tab = name=>page.click('#dock-bar [data-tab='+name+']');
  const position = () => page.evaluate(()=>document.querySelector('#patch-options').getBoundingClientRect().top);
  const top=await position();
  await page.click('#knob-trace');
  assert.equal(await position(),top);
  assert.equal(await page.getAttribute('#dock-live','aria-pressed'),'true');
  await page.click('#tl-first');
  assert.equal(await page.textContent('#tl-clock'),'Live 20');
  assert.equal(await page.evaluate(()=>app.timeline._soloNode),saved[2]);
  await page.click('#knob-trace');
  assert.equal(await page.evaluate(()=>app.timeline._soloNode),null);
  assert.deepEqual(await experiment(),saved);
  const live=await model();
  await tab('batch');
  assert.ok(await page.isVisible('#mc-scope'));
  await page.fill('#mc-runs','20'); await page.fill('#mc-steps','40'); await page.fill('#mc-seed','route');
  await page.click('#mc-run');
  const bar='#mc-results button.mc-bar:not([disabled])';
  await page.locator(bar).first().click();
  const cohort=()=>page.locator('#mc-results .mc-bar[aria-pressed=true]').first().getAttribute('aria-label');
  const selected=await cohort();
  const inView = () => page.evaluate(()=>{
    const bounds = id=>document.getElementById(id).getBoundingClientRect();
    return ['field-step','field-trial','patch-options'].every(id=>{
      const b=bounds(id);
      return b.top>0 && b.bottom < bounds('knob-trail').top && b.width>0;
    });
  });
  assert.ok(await inView());
  await page.focus('#field-step');
  for (const [key,step] of [['Home',0],['End',80],['Home',0]]) {
    await page.keyboard.press(key);
    assert.equal((await experiment())[3],step);
  }
  await page.click('#patch-result');
  assert.equal((await experiment())[3],21);
  await page.focus('#patch-result');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(()=>!!document.activeElement.closest('.knob-next')));
  await page.click('#patch-other');
  assert.deepEqual(await experiment(),saved);
  assert.ok(await inView());
  await page.click('#dock-focus');
  await page.focus('#mc-runs'); await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#dock-focus','aria-pressed'),'false');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>app._tab),null);
  assert.equal(await page.evaluate(()=>app._knob.patchOpen),true);
  await tab('mixer'); assert.deepEqual(await experiment(),saved);
  await tab('batch'); assert.equal(await cohort(),selected);
  await tab('mixer'); assert.equal(await model(),live);
  await page.click('#dock-live');
  await page.focus('#patch-other'); await page.keyboard.press('Enter');
  assert.equal(await page.getAttribute('#dock-preview','aria-pressed'),'true');
  assert.equal((await experiment())[3],41);
  await page.click('#knob-wide');
  assert.ok(await page.isVisible('#patch-compact'));
  assert.match(await page.textContent('#patch-compact'),/1 link changed/);
  await page.click('#patch-restore-all'); await ready();
  assert.ok(await page.isHidden('#patch-compact'));
  assert.equal((await watch())[0],46);
  await page.click('#knob-undo'); await ready();
  assert.equal((await watch())[0],55);
  await page.click('#knob-wide');
  await page.setViewportSize({width:940,height:720});
  await page.waitForSelector('#patch-compact',{state:'visible'});
  await page.setViewportSize({width:1280,height:720});
  await page.waitForSelector('#patch-tools',{state:'visible'});
  assert.equal(await model(),live);
  await page.reload();
  await page.evaluate(()=>{
    const a=window.app;
    a._clearAll();
    a.diagram.loadJSON(dslParse('economy v1\nsource A @ 100,100\npool X @ 300,100 goal >= 12\npool Y @ 300,300\nA -> X : 3\nA -> X : 1\nA -> Y : 0'));
    a._resetHistory(); a.engine.reset(); a.renderer.render();
    a._knobWatch=[...a.diagram.nodes.values()].find(n=>n.label==='Y').id;
    a._openKnob([...a.diagram.connections.keys()][0]);
    if(!a._flowOn()) document.getElementById('knob-flow-on').click();
    const v=document.getElementById('knob-value');
    v.value='5'; v.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await page.selectOption('#knob-wire',{label:'A → X (2)'}); await ready();
  assert.deepEqual(await page.evaluate(()=>{const k=app._knob;return [k.before.last,k.after.last,k.split,k.flow.from,k.flow.to]}),[3,2,null,3,2]);
  assert.equal(await page.textContent('#knob-first'),'Match through step 2');
  assert.ok(await page.isDisabled('#knob-first'));
  assert.match(await page.textContent('#knob-flow-said'),/by step 3 → 2/);
  assert.match(await page.evaluate(()=>app._knob.said.join(' ')),/Match through step 2/);
  // Packed so close that nothing beside the wire is clear: rather no badge than one over a node. Zoomed in there is room.
  await page.evaluate(()=>{
    const a=window.app, d=a.diagram, rows=[];
    a._closeKnob(); a._clearAll();
    for (let y=0;y<9;y++) rows.push(Array.from({length:9},(_,x)=>{
      const n=d.addNode(new MNode(NodeType.POOL,x*150,y*130)); n.label='Pool '+x+y; n.setCount(500,'#90a4ae'); return n;
    }));
    for (const row of rows) for (let x=1;x<9;x++) d.addConnection(new MConnection(row[x-1].id,row[x].id));
    a._resetHistory(); a.engine.reset(); a.renderer.render();
    const wire=[...d.connections.values()].find(c=>c.sourceId===rows[4][3].id);
    a._knobWatch=rows[4][5].id; a._openKnob(wire.id);
    a._knob.patchOpen=true; a._knob.routeId=wire.id; a._refreshKnob(); a._stayAt(3);
  });
  await page.waitForFunction(()=>app._played() && app._knob.routeTable?.runs[0]);
  const zoomed = zoom => page.evaluate(zoom=>{
    const R=app.renderer, r=R.canvasRect(); R.zoomTo(zoom); R.setPan(r.width/2-525*R._scale,r.height/2-520*R._scale);
  },zoom);
  await zoomed(.4);
  assert.deepEqual(await badge(),{shown:false,lead:0});
  await page.click('#patch-transfer');
  assert.equal(await page.evaluate(()=>app._knob.at),4);
  assert.deepEqual(await badge(),{shown:false,lead:0});
  await zoomed(1.6);
  const roomy=await badge();
  assert.deepEqual([roomy.shown,roomy.under,roomy.inside],[true,[],true]);
};
