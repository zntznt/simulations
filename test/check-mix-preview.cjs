'use strict';

module.exports = async function checkMixPreview(p,assert) {
 const x=await p.evaluate(()=>{
   app._demoFactory();app.diagram.seed='perf';app._resetHistory();app.engine.reset();app.renderer.render();
   const id=name=>[...app.diagram.nodes.values()].find(n=>n.label===name).id;
   document.getElementById('knob-steps').value='80';
   app._knobWatch=id('Shipping');app._openKnob(id('Circuit Lab'));
   return id("Circuit Lab")+" inputAmount";
 });
 await p.selectOption('#field-any',x);
 const ready=()=>p.waitForFunction(()=>app._played() && app._mixed().every(x=>{
   const m=app._knob.meters.get(app._knobRef(x));
   return m && m.now.size===m.points.length;
 }));
 await ready();
 const row=name=>p.locator('#knob-held-list li').filter({hasText:name});
 const assembly=row('Assembly Station'), lab=row('Circuit Lab');
 const targets=()=>assembly.locator('.mix-near button:enabled').evaluateAll(bs=>bs.map(b=>Number(b.dataset.value)));
 const start=await p.evaluate(()=>JSON.stringify(app.diagram.toJSON()));
 assert.deepEqual(await targets(),[1,6]);
 await p.selectOption('#knob-count','step');
 await p.evaluate(()=>app._stayAt(0));
 assert.deepEqual(await targets(),[]);
 await p.selectOption('#knob-count','end');
 assert.deepEqual(await targets(),[1,6]);
 await p.selectOption('#knob-count','path');
 const input=lab.locator('input[type=number]');
 await input.fill('10');await input.press('Enter');await ready();
 assert.deepEqual(await targets(),[]);
 const prev=lab.locator('.mix-near button').first();
 await prev.hover();
 assert.match(await lab.locator('.mix-near span').innerText(),/step .*→/);
 assert.match(await prev.getAttribute('aria-label'),/Shipping.*step \d+/);
 const v=Number(await prev.getAttribute('data-value'));
 assert.ok(v<10);
 assert.equal(await input.inputValue(),'10');
 await prev.click();await ready();
 assert.equal(await input.inputValue(),String(v));
 await input.fill('3');await input.press('Enter');await ready();
 assert.deepEqual(await targets(),[1,6]);
 const next=assembly.locator('.mix-near button').last();
 await next.focus();
 assert.match(await assembly.locator('.mix-near span').innerText(),/step .*→/);
 await next.press('Enter');await ready();
 assert.equal(await assembly.locator('input[type=number]').inputValue(),'6');
 assert.equal(await p.evaluate(()=>JSON.stringify(app.diagram.toJSON())),start);
};
