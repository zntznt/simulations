'use strict';

module.exports = async function checkFinding(p, assert) {
  const ready = () => p.waitForFunction(() => app._knob && app._played());
  const model = () => p.evaluate(() => JSON.stringify([app.diagram.toJSON(),app.engine.captureState(),app._undoStack]));
  const open = async data => {
    await p.click('#btn-file-menu');
    const [picker] = await Promise.all([p.waitForEvent('filechooser'),p.click('#btn-load')]);
    await picker.setFiles({name:'saved.finding.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  };
  const turn = async value => {
    await p.fill('#knob-value', String(value));
    await p.press('#knob-value', 'Enter');
    await ready();
  };
  // Identical labels: only the second pool is turned and watched.
  const id = await p.evaluate(() => {
    const app = window.app;
    const base = {seed:'pair',connections:[],nodes:['left','right'].map((id,i) => ({
      id, type:'pool', label:'Tank', resources:3, x:150+i*200, y:150,
    }))};
    app.diagram.loadJSON(base);
    app.engine.reset(); app._resetHistory(); app.renderer.render();
    app._knobWatch = 'right';
    app._openKnob('right');
    return 'right';
  });
  await ready();
  await turn(7);
  await p.press('#field-step','Home');
  const before = await model();
  await p.click('#btn-file-menu');
  const [file] = await Promise.all([p.waitForEvent('download'),p.click('#btn-finding')]);
  const saved = JSON.parse(require('node:fs').readFileSync(await file.path(), 'utf8'));
  assert.equal(saved.at,0);
  assert.equal(saved.watch,id);
  assert.equal(saved.trial[0],7);
  assert.equal(saved.original[0],3);
  await turn(8);
  const confirm = p.locator('#guard-confirm');
  await open(saved);
  await p.click('#guard-cancel');
  assert.equal(await p.inputValue('#knob-value'),'8');
  await open(saved);
  await confirm.click();
  await p.locator('#knob-stops .kept').first().waitFor();
  assert.deepEqual(await p.evaluate(() => [app._knob.watch,app._knob.id,app._knob.value,app._knob.at]),[id,id,7,0]);
  await p.click('#knob-undo'); await ready();
  assert.equal(await p.inputValue('#knob-value'),'8');
  await open({...saved,trial:[7,8]});
  await confirm.click();
  await p.locator('#app-toast').filter({hasText:'Recalculated readings differ'}).waitFor();
  await p.click('#knob-undo'); await ready();
  await open({...saved,routes:[]});
  await p.locator('#app-toast').filter({hasText:'Invalid or unsupported'}).waitFor();
  await open({...saved,tried:[{...saved.tried[0],key:'unknown'}]});
  await p.locator('#app-toast').filter({hasText:'Unknown control'}).waitFor();
  assert.equal(await p.inputValue('#knob-value'),'8');
  assert.equal(await model(),before);
  await p.click('#knob-close');
  await p.evaluate(() => { window.app.diagram.seed = 'different'; });
  const changed = await model();
  await open(saved);
  await p.locator('#guard-message').filter({hasText:'Model or seed differs'}).waitFor();
  assert.equal(await confirm.isVisible(),false);
  await p.click('#guard-cancel');
  assert.equal(await model(),changed);
};
