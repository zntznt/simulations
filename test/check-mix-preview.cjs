'use strict';

module.exports = async function checkMixPreview(p,assert) {
 const ready=()=>p.waitForFunction(()=>app._played() && app._mixed().every(x=>{
   const m=app._knob.meters.get(app._knobRef(x));
   return m && m.now.size===m.points.length;
 }));
 const listen=label=>p.selectOption('#knob-watch',{label});
 // Arrive as a visitor does: an empty canvas, the template, a run seed, then Fieldwork.
 await p.click('#field-entry');
 await p.getByRole('button',{name:'Load Megafactory Line',exact:true}).click();
 await p.click('#guard-confirm');
 const seed=p.getByRole('textbox',{name:'Run seed',exact:true});
 await seed.fill('perf');await seed.press('Enter');
 assert.equal(await p.evaluate(()=>app.diagram.seed),'perf');
 await p.click('#field-entry');await ready();
 await p.fill('#knob-steps','80');await p.press('#knob-steps','Enter');await ready();
 await listen('Shipping');
 await p.selectOption('#field-any',{label:'Circuit Lab, Consumes'});await ready();
 // Fieldwork opens on an upstream setting, so its starter strips do not include the station.
 await p.selectOption('#knob-add',{label:'Assembly Station, Process time'});await ready();
 assert.deepEqual(await p.evaluate(()=>{
   const k=app._knob, name=id=>app.diagram.nodes.get(id).label;
   return [name(k.id),k.key,name(k.watch),k.steps,k.tried.size];
 }),['Circuit Lab','inputAmount','Shipping',80,0]);
 const row=name=>p.locator('#knob-held-list li').filter({hasText:name});
 const assembly=row('Assembly Station'), lab=row('Circuit Lab');
 const targets=()=>assembly.locator('.mix-near button[data-value]:enabled').evaluateAll(bs=>bs.map(b=>Number(b.dataset.value)));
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
 const impact=assembly.locator('.mix-link');
 assert.equal(await impact.innerText(),'8 → 0 differ ↗');
 assert.match(await impact.getAttribute('title'),/No longer differs at 1, 6, 8/);
 const swap=await p.evaluate(()=>app._sampleChange(app._knob,[1,6],[6,8],'Turn'));
 assert.equal(swap.summary,'1 in · 1 out');
 assert.match(swap.detail,/No longer differs at 1 · Now differs at 8/);
 assert.match(await impact.getAttribute('title'),/Circuit Lab, Consumes 3 → 10.*Shipping/);
 assert.equal(await lab.getAttribute('data-impact'),'source');
 assert.equal(await assembly.getAttribute('data-impact'),'changed');
 const staged=()=>p.evaluate(()=>JSON.stringify([[...app._knob.tried],app._knob.past.length,app._knob.watch]));
 const beforeMap=await staged();
 const link=assembly.locator('.mix-link');
 await link.press('Enter');
 await p.waitForFunction(()=>app._knob.map && app._cellRuns().length===25);
 assert.equal(await staged(),beforeMap);
 assert.equal(await p.evaluate(()=>document.activeElement.id),'knob-grid');
 const grid=p.locator('#knob-grid');
 assert.match(await grid.locator('caption').innerText(),/Shipping.*3 → 10/);
 const dots=await grid.evaluate(el=>[...el.rows[0].cells].slice(1).map((th,i)=>[Number(th.textContent),
   [...el.rows].slice(1).filter(r=>r.cells[i+1].hasAttribute('data-mix-delta')).length]));
 assert.ok(new Map(dots).get(3)>0);
 assert.equal(new Map(dots).get(10),0);
 assert.equal(await p.evaluate(()=>app._knob.map.rows.includes(1)),true);
 const edge=p.locator('#mix-boundary');
 assert.ok(await edge.isVisible());
 const marked=()=>grid.locator('td[data-boundary]').evaluateAll(cells=>cells.map(c=>[c.parentNode.cells[0].textContent,c.closest('table').rows[0].cells[c.cellIndex].textContent]));
 assert.deepEqual(await marked(),[['1','9'],['1','10']]);
 assert.match(await edge.innerText(),/1 ?\/ ?4/);
 assert.match(await edge.innerText(),/9: step .*10: same/);
 const stops=p.locator('#knob-stops .kept');
 const capture=async n=>{await p.click('#knob-capture');assert.equal(await stops.count(),n);};
 await capture(1);
 await p.click('#mix-next');
 assert.deepEqual(await marked(),[['2','9'],['2','10']]);
 await capture(2);
 assert.match(await stops.nth(1).getAttribute('aria-label'),/row 2.*9.*10/);
 await p.press('#mix-prev','Enter');await p.press('#mix-prev','Enter');
 assert.deepEqual(await marked(),[['5','9'],['5','10']]);
 // A partial grid must not keep stale boundaries or bridge an unplayed column.
 await p.evaluate(()=>{
   const m=app._knob.map, key=[9,5].join();
   window.missingPair=m.runs.get(key);m.runs.delete(key);app._drawMap();
 });
 assert.equal(await edge.isVisible(),false);
 assert.deepEqual(await marked(),[]);
 await p.evaluate(()=>{
   app._knob.map.runs.set('9,5',window.missingPair);delete window.missingPair;app._drawMap();
 });
 assert.deepEqual(await marked(),[['5','9'],['5','10']]);
 assert.equal(await staged(),beforeMap);
 await grid.press('ArrowLeft');await grid.press('ArrowUp');
 assert.match(await p.locator('#knob-map-said').innerText(),/step [0-9]+: .*→/);
 assert.equal(await staged(),beforeMap);
 // Equal last readings can hide timing changes or an interior spike.
 const check=p.locator('#gap-check'), points=p.locator('#gap-points button');
 assert.match(await check.innerText(),/3–8.*row 2/);
 await check.press('Enter');
 await p.waitForFunction(()=>document.querySelectorAll('#gap-points button').length===4);
 assert.equal(await points.locator('b').allTextContents().then(v=>v.join()),'57,57,57,57');
 await points.nth(2).focus();
 assert.match(await p.locator('#gap-result').innerText(),/step [0-9]+:/);
 await p.click('#gap-next');assert.equal(await points.count(),0);
 await p.click('#gap-prev');assert.equal(await points.count(),4);
 // A new listener must invalidate a pending expansion, including cached reads.
 // Only the held reading is injected. The switch itself uses the visible Watch menu.
 await p.evaluate(()=>{
   const m=app._knob.map, held=window.heldGap={map:m,original:m.playPair};
   m.playPair=()=>new Promise(resolve=>{held.finish=resolve;});
   held.pending=app._followGap();
 });
 assert.equal(await p.locator('#gap-follow').innerText(),'Measuring…');
 await listen('Gear Press');
 // Finish before restoring playPair, so the listener alone must cancel the expansion.
 await p.evaluate(async()=>{
   const {map,original,finish,pending}=window.heldGap;
   finish(null);await pending;
   map.playPair=original;delete window.heldGap;
 });
 assert.equal(await p.locator('#gap-area').isVisible(),false);
 assert.equal(await points.count(),0);
 assert.match(await check.innerText(),/3–8.*row 1/);
 await check.click();
 await p.waitForFunction(()=>document.querySelectorAll('#gap-points button').length===4);
 assert.deepEqual(await points.locator('b').allTextContents(),['0','2','0','0']);
 assert.equal(await points.nth(1).getAttribute('data-change'),'end');
 assert.match(await p.locator('#gap-result').innerText(),/Gear Press at 5: 2/);
 assert.equal(await grid.locator('[data-gap-end]').count(),2);
 const follow=p.locator('#gap-follow'), area=p.locator('#gap-area');
 const gear=await staged();
 const trace=p.locator('#gap-trace'), links=p.locator('#field-links');
 await trace.click();
 await p.waitForFunction(()=>document.querySelector('#field-links [data-wire]'));
 const viewport=p.viewportSize();
 for (const width of [1280,1030,1000]) {
   await p.setViewportSize({width,height:700});
   await p.waitForFunction(w=>innerWidth===w,width);
   assert.match(await links.innerText(),/Trace \(3,1\) → \(5,1\)/);
   assert.match(await p.innerText('#trial-scope'),/staged \(10,3\) · Preview 0/);
   assert.ok(await links.evaluate(el=>[...el.querySelectorAll('[role=status] > *')].every(x=>x.scrollWidth<=x.clientWidth && x.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom)));
   if (width>1060) continue;
   // scrollWidth is rounded and can miss an ellipsis. Measure the whole name on a loose copy.
   const fit=await links.evaluate(el=>{
     const name=el.querySelector('[data-wire]'), status=name.parentNode, copy=name.cloneNode(true);
     copy.style.cssText='position:absolute;width:max-content;max-width:none;overflow:visible';
     status.append(copy);
     const need=copy.getBoundingClientRect().width;
     copy.remove();
     const box=name.getBoundingClientRect(), amount=status.querySelector('strong').getBoundingClientRect();
     return {need,has:box.width,clear:box.right<=amount.left,
       inside:amount.right<=status.getBoundingClientRect().right+.5 && el.scrollWidth<=el.clientWidth};
   });
   assert.ok(fit.need<=fit.has+.01,`link name needs ${fit.need}, has ${fit.has} at ${width}`);
   assert.ok(fit.clear && fit.inside);
 }
 await p.setViewportSize(viewport);
 const firstLink=await links.locator('[data-wire]').getAttribute('data-wire');
 const path=p.locator('.field-wires .transfer');
 assert.equal(await path.getAttribute('data-wire'),firstLink);
 // Check the displayed amount against two independent single-wire simulations.
 const measured=await p.evaluate(wire=>{
   const k=app._knob;
   const run=v=>{
     const it=traceRun(k.base,k,v,k.steps,wire,[{...k.two,value:1}]);
     let next;do next=it.next();while(!next.done);
     return next.value.moved;
   };
   const a=run(3),b=run(5),step=a.findIndex((v,i)=>v!==b[i]);
   return [step,a[step],b[step]];
 },firstLink);
 assert.ok(measured[0]>0);
 assert.ok((await links.innerText()).includes('Step '+measured[0]));
 assert.ok((await links.innerText()).includes(measured[1]+' → '+measured[2]));
 await p.click('#link-next');
 assert.notEqual(await path.getAttribute('data-wire'),firstLink);
 await p.press('#link-prev','Enter');
 assert.equal(await path.getAttribute('data-wire'),firstLink);
 assert.match(await links.innerText(),/\(3,1\) → \(5,1\)/);
 await p.press('#link-prev','ArrowRight');
 assert.notEqual(await path.getAttribute('data-wire'),firstLink);
 await p.press('#link-prev','Escape');
 assert.equal(await path.count(),0);
 await trace.click();
 await p.waitForFunction(()=>document.querySelector('.field-wires .transfer'));
 await points.last().click();
 assert.equal(await links.isVisible(),false);
 assert.equal(await path.count(),0);
 await points.nth(1).click();
 assert.equal(await staged(),gear);
 assert.equal(await follow.innerText(),'Follow across rows');
 await follow.press('Enter');
 await p.waitForFunction(()=>document.querySelectorAll('#gap-area button').length===20);
 assert.equal(await points.first().isVisible(),false);
 const matrix=()=>area.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll('td')].map(c=>c.textContent).join()));
 assert.deepEqual(await matrix(),['0,0,2,0,0,0','4,2,2,0,0,0','6,6,6,5,0,0','5,5,5,4,4,2','6,4,4,6,6,6']);
 const selected=area.locator('[aria-pressed=true]');
 assert.equal(await selected.innerText(),'2');
 assert.equal(await selected.getAttribute('data-change'),'end');
 await selected.press('ArrowDown');
 assert.match(await p.locator('#gap-result').innerText(),/5.*2.*4.*0/);
 assert.equal(await staged(),gear);
 assert.equal(await p.evaluate(()=>app._cellRuns().length),25);
 // Crossing another cell on the way to Try must not change the chosen pair.
 const take=p.locator('#gap-try'), undo=p.locator('#knob-undo');
 await area.locator('button').last().hover();
 assert.match(await p.locator('#gap-result').innerText(),/Preview/);
 assert.match(await take.innerText(),/Try pair.*5.*2/);
 const trial=()=>p.evaluate(()=>{const k=app._knob;return [k.value,k.two.value,k.past.length,app._reading(k.after).at(-1)];});
 const depth=JSON.parse(gear)[1];
 await take.click();await ready();
 assert.deepEqual(await trial(),[5,2,depth+1,2]);
 assert.equal(await undo.innerText(),'Undo pair');
 assert.equal(await p.evaluate(()=>JSON.stringify(app.diagram.toJSON())),start);
 await undo.click();await ready();
 await p.waitForFunction(()=>document.querySelectorAll('#gap-area button').length===20);
 assert.equal(await staged(),gear);
 assert.match(await take.innerText(),/Try pair.*5.*2/);
 assert.equal(await selected.innerText(),'2');
 await follow.click();assert.equal(await points.first().isVisible(),true);
 await points.nth(1).press('Enter');
 assert.match(await take.innerText(),/Try pair.*5.*1/);
 await take.press('Enter');await ready();
 assert.deepEqual(await trial(),[5,1,depth+1,2]);
 await undo.press('Enter');await ready();
 await p.waitForFunction(()=>document.querySelectorAll('#gap-points button').length===4);
 assert.equal(await staged(),gear);
 await follow.click();assert.equal(await area.isVisible(),true);
 await check.click();assert.equal(await points.count(),0);
 await check.press('Enter');assert.equal(await points.count(),4);
 // Undo respects a newer listener instead of restoring incompatible samples.
 await take.click();await ready();
 await listen('Shipping');
 await undo.click();await ready();
 assert.equal(await take.isVisible(),false);
 assert.equal(await staged(),beforeMap);
 assert.equal(await p.evaluate(()=>app._cellRuns().length),25);
 await p.click('#knob-map-on');await ready();
 assert.equal(await edge.isVisible(),false);
 assert.equal(await staged(),beforeMap);
 await p.selectOption('#knob-count','step');
 assert.equal(await assembly.getAttribute('data-impact'),null);
 await p.selectOption('#knob-count','path');
 assert.equal(await assembly.locator('.mix-near span').innerText(),'No sampled Δ');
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
 // Widen the gap deliberately. Actual pair runs should narrow 3–14
 // to 9–10 without replacing the grid or committing trial edits.
 await input.fill('16');await input.press('Enter');await ready();
 const wide=await staged();
 await link.click();
 await p.waitForFunction(()=>app._knob.map && app._cellRuns().length===25);
 assert.deepEqual(await marked(),[['1','3'],['1','14']]);
 const measure=p.locator('#mix-between'), back=p.locator('#mix-wider');
 const saveFinding=async()=>{
   await p.click('#btn-file-menu');
   const [download]=await Promise.all([p.waitForEvent('download'),p.click('#btn-finding')]);
   return JSON.parse(require('node:fs').readFileSync(await download.path(),'utf8'));
 };
 // Two files from one chain, either side of its last measurement.
 const early={}, late={};
 for (const v of [8,11,9,10]) {
   assert.equal(await measure.innerText(),'Measure '+v);
   if(v===10){
     await capture(3);
     early.text=await edge.innerText();
     early.file=await saveFinding();
   }
   await measure.press('Enter');
   await p.waitForFunction(v=>document.getElementById('mix-between').innerText!=='Measure '+v &&
     !document.getElementById('mix-between').getAttribute('aria-busy'),v);
 }
 assert.equal(await measure.isDisabled(),true);
 await capture(4);
 late.text=await edge.innerText();
 late.file=await saveFinding();
 assert.deepEqual(early.file.boundary.probes.map(a=>a[0]),[8,11,9]);
 assert.deepEqual(late.file.boundary.probes.map(a=>a[0]),[8,11,9,10]);
 assert.match(await edge.innerText(),/within 3–14/);
 assert.match(await edge.innerText(),/9: step .*10: same/);
 assert.equal(await staged(),wide);
 assert.equal(await p.evaluate(()=>app._knob.map.cols.join()),'3,14,15,16,17');
 await back.press('Enter');
 assert.equal(await measure.innerText(),'Measure 10');
 await p.click('#mix-next');
 assert.equal(await measure.innerText(),'Measure 8');
 await p.click('#mix-prev');
 assert.equal(await measure.innerText(),'Measure 10');
 // A late result must not reopen the map or change the trial.
 await p.evaluate(()=>{
   app._knob.map.playPair=()=>new Promise(resolve=>{window.finishProbe=resolve;});
   window.probe=app._measureBetween();
 });
 assert.equal(await measure.getAttribute('aria-busy'),'true');
 await p.click('#knob-map-on');
 await p.evaluate(async()=>{
   window.finishProbe(null);await window.probe;
   delete window.finishProbe;delete window.probe;
 });
 assert.equal(await edge.isVisible(),false);
 assert.equal(await staged(),wide);
 await input.fill('3');await input.press('Enter');await ready();
 const next=assembly.locator('.mix-near button[data-value]').last();
 await next.focus();
 assert.match(await assembly.locator('.mix-near span').innerText(),/step .*→/);
 await next.press('Enter');await ready();
 assert.equal(await assembly.locator('input[type=number]').inputValue(),'6');
 // A cold Map must recover a specific question, not just the 25 cells.
 const recallStop=async stop=>{
   await stop.click();
   await p.waitForFunction(()=>app._knob.map && app._cellRuns().length===25);
   await edge.waitFor();
 };
 const recall=i=>recallStop(stops.nth(i));
 await p.click('#knob-close');
 await p.click('#field-entry');
 await ready();
 await recall(0);
 assert.deepEqual(await marked(),[['1','9'],['1','10']]);
 await recall(1);
 assert.deepEqual(await marked(),[['2','9'],['2','10']]);
 await undo.click();await edge.waitFor();
 assert.deepEqual(await marked(),[['1','9'],['1','10']]);
 await recall(2);
 assert.equal(await measure.innerText(),'Measure 10');
 await recall(3);
 assert.match(await edge.innerText(),/9: step .*10: same/);
 await back.press('Enter');
 assert.equal(await measure.innerText(),'Measure 10');
 await p.click('#mix-next');
 assert.equal(await measure.innerText(),'Measure 8');
 await p.click('#mix-prev');
 assert.equal(await measure.innerText(),'Measure 10');
 await recall(3);
 assert.match(await edge.innerText(),/9: step .*10: same/);
 await capture(4); // unchanged recall deduplicates, even after Wider
 const saved=await saveFinding();
 assert.equal(saved.version,3);
 assert.deepEqual(saved.boundary.probes.map(a=>a[0]),[8,11,9,10]);
 await p.click('#knob-map-on');await ready();
 const reopen=async data=>{
   await p.click('#btn-file-menu');
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#btn-load')]);
   await picker.setFiles({name:'map.finding.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 };
 const notice=hasText=>p.locator('#app-toast').filter({hasText}).waitFor();
 const malformed=structuredClone(saved);
 malformed.boundary.probes[0][0]=7;
 await reopen(malformed);await notice('Invalid or unsupported');
 // Preserve the final interval but falsify a sample in both paths.
 const altered=structuredClone(saved);
 altered.boundary.probes.at(-1)[1][1]++;
 altered.boundary.probes.at(-1)[2][1]++;
 await reopen(altered);await p.click('#guard-confirm');await notice('Midpoint readings differ');
 assert.equal(await measure.innerText(),'Measure 8');
 await undo.click();await ready();
 await reopen(saved);await p.click('#guard-confirm');await notice('Boundary and traces');
 assert.match(await edge.innerText(),/9: step .*10: same/);
 assert.equal(await measure.isDisabled(),true);
 await back.press('Enter');
 assert.equal(await measure.innerText(),'Measure 10');
 await p.click('#mix-next');
 assert.equal(await measure.innerText(),'Measure 8');
 await p.click('#mix-prev');
 assert.equal(await measure.innerText(),'Measure 10');
 assert.equal(await p.evaluate(()=>JSON.stringify(app.diagram.toJSON())),start);

 // A later visit: the same model from autosave, an empty Trail, both files.
 await p.reload();
 await p.waitForFunction(()=>window.app?.diagram?.nodes?.size>0 && app._docked);
 // The id counter may move on load. It is not part of the model.
 const model=json=>{const o=JSON.parse(json);delete o._idSeq;return o;};
 const current=()=>p.evaluate(()=>JSON.stringify(app.diagram.toJSON()));
 assert.deepEqual(model(await current()),model(start));
 assert.equal(await p.locator('#knob-stops li').count(),0);
 const guard=p.locator('#guard-message');
 for (const [i,finding] of [early,late].entries()) {
   await reopen(finding.file);
   await guard.waitFor();
   finding.guard=await guard.innerText();
   await p.click('#guard-confirm');
   // The capture and its toast come together, so the count rules out the last file's toast.
   await stops.nth(i).waitFor();
   const said=await p.locator('#app-toast').textContent();
   assert.match(said,/^Boundary and traces match the file\. Captured as \d+\.$/);
   // Automatic stops share the numbering. Take the number from the toast, not the position.
   finding.stop=stops.filter({hasText:new RegExp('^'+said.match(/as (\d+)/)[1]+'$')});
   assert.equal(await finding.stop.count(),1);
   assert.equal(await edge.innerText(),finding.text);
 }
 assert.equal(await stops.count(),2);
 assert.match(early.guard,/Measured: 8 → 11 → 9\s+9: /);
 assert.match(late.guard,/Measured: 8 → 11 → 9 → 10\s+9: /);
 // Pointing at a stop must tell them apart, whatever the buttons themselves show.
 for (const finding of [early,late]) {
   await finding.stop.hover();
   Object.assign(finding,await p.locator('#knob-trail-said').evaluate(el=>({
     line:el.textContent})));
   finding.label=await finding.stop.getAttribute('aria-label');
   finding.face=await finding.stop.evaluate(b=>[b.dataset.name,b.dataset.values].join(' '));
 }
 assert.match(early.line,/9.*11/);
 assert.match(late.line,/9.*10/);
 assert.notEqual(early.line,late.line);
 // The distinguishing interval must be visible without recalling either stop.
 assert.equal(early.face,'row 1 9–11');
 assert.equal(late.face,'row 1 9–10');
 assert.match(early.label,/Boundary row 1 vs 3, 9–11/);
 assert.match(late.label,/Boundary row 1 vs 3, 9–10/);
 const shows=async finding=>{
   await recallStop(finding.stop);
   assert.equal(await edge.innerText(),finding.text);
 };
 // Leave each stop for an interval neither one holds. Otherwise the recall
 // finds itself already there and would prove nothing.
 const widerTo=async v=>{await back.press('Enter');assert.equal(await measure.innerText(),'Measure '+v);};
 await shows(early);
 await measure.press('Enter');
 await p.waitForFunction(()=>document.getElementById('mix-between').innerText==='Adjacent values');
 assert.equal(await edge.innerText(),late.text);
 assert.deepEqual((await saveFinding()).boundary,late.file.boundary);
 await widerTo(10);await widerTo(9);
 await shows(early);
 await widerTo(9);
 await shows(late);
 await widerTo(10);await widerTo(9);
 await shows(early);
 await widerTo(9);
 await shows(late);
 assert.equal(await stops.count(),2);
 for (const finding of [early,late]) {
   await finding.stop.hover();
   assert.equal((await finding.stop.getAttribute('aria-label')).replace(', same changes as now',''),
     finding.label.replace(', same changes as now',''));
 }
 assert.deepEqual(model(await current()),model(start));
};
