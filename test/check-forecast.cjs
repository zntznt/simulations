'use strict';

module.exports = async function checkForecast(p,assert) {
 const [x]=await p.evaluate(()=>{
   app._demoFactory();app.diagram.seed='perf';app._resetHistory();app.engine.reset();app.renderer.render();
   const id=name=>[...app.diagram.nodes.values()].find(n=>n.label===name).id;
   document.getElementById('knob-steps').value='80';
   app._knobWatch=id('Shipping');app._openKnob(id('Circuit Lab'));
   return [id('Circuit Lab')+' inputAmount'];
 });
 await p.selectOption('#field-any',x);await p.fill('#knob-value','10');await p.press('#knob-value','Tab');
 await p.waitForFunction(()=>app._played() && app._knob.value===10);
 const ready=()=>p.waitForFunction(()=>app._played() && app._knob.range.length>1 && app._knob.range.every(v=>app._knob.lines.has(v)));
 await ready();
 const marked=()=>p.locator('#field-samples [data-split]').evaluateAll(bs=>bs.map(b=>Number(b.dataset.value)));
 const expected=()=>p.evaluate(()=>{
   const k=app._knob;
   return k.range.filter(v=>app._reading(k.lines.get(v)).some((x,i)=>x!==app._reading(k.after)[i]));
 });
 const before=await expected();
 assert.ok(before.length && !before.includes(10));
 assert.deepEqual(await marked(),before);
 const sample=p.locator('#field-samples [data-split]').first(), cue=p.locator('#field-forecast');
 assert.match(await cue.innerText(),/Shipping/);
 await sample.hover();
 const first=await sample.getAttribute('data-split');
 assert.ok((await cue.innerText()).includes('step '+first+':'));
 assert.match(await cue.innerText(),/→/);
 assert.equal(await p.evaluate(()=>app._knob.value),10);
 await p.mouse.move(400,90);
 await p.locator('#field-samples [aria-pressed=true]').press('Home');
 assert.ok((await cue.innerText()).includes('step '+first+':'));
 await p.keyboard.press('Tab');
 assert.equal(await p.evaluate(()=>app._knob.sample),null,'leaving the strip ends the audition');
 assert.match(await p.innerText('#field-ref'),/^Model/);
 assert.match(await p.innerText('#field-trial'),/^Tried/);
 assert.equal(await p.inputValue('#knob-value'),'10');
 await p.keyboard.press('Shift+Tab');
 assert.equal(await p.evaluate(()=>app._knob.sample),10,'return to the staged sample');
 await p.keyboard.press('Home');
 await p.keyboard.press('Enter');
 await p.waitForFunction(()=>app._played() && app._knob.value===app._knob.range[0]);
 await ready();
 assert.deepEqual(await marked(),await expected());
 assert.ok((await marked()).includes(10));
};
