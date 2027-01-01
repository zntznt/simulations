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

  // Two findings of one model in one visit: the same listener, another setting and step.
  await turn(9);
  await p.press('#field-step','End');
  await p.click('#btn-file-menu');
  const [other] = await Promise.all([p.waitForEvent('download'),p.click('#btn-finding')]);
  const second = JSON.parse(require('node:fs').readFileSync(await other.path(), 'utf8'));
  assert.equal(second.model,saved.model);
  assert.equal(second.watch,saved.watch);
  assert.ok(second.at > saved.at);
  assert.deepEqual([second.original[second.at],second.trial[second.at]],[3,9]);
  const kept = f => p.locator(`#knob-stops .kept[data-reading="Tank 3 → ${f.trial[f.at]} · t${f.at}"]`);
  const is = (f, name, value) => kept(f).and(p.locator(`[${name}="${value}"]`)).waitFor();
  const resume = async f => {
    await open(f);
    await confirm.click();
    await is(f,'aria-current',true);
    // The number ties the message to this file, not to the one opened before it.
    const said = 'Both traces match the file. Captured as ' + await kept(f).textContent() + '.';
    await p.waitForFunction(text => document.getElementById('app-toast').textContent === text, said);
    assert.equal(await p.inputValue('#knob-value'),String(f.trial[f.at]));
    assert.equal(await p.inputValue('#field-step'),String(f.at));
  };
  await resume(saved);
  await resume(second);
  assert.notEqual(await kept(saved).textContent(),await kept(second).textContent());
  assert.equal(await model(),before);

  // Edit the watched pool in its settings, then play a step so there is a live run to disturb.
  await p.click('#knob-close');
  await p.locator('[data-id="' + id + '"]').first().click();
  const amount = p.locator('#props-content').getByLabel('Starting amount',{exact:true});
  await amount.fill('5');
  await amount.press('Tab');
  await p.click('#btn-step');
  assert.deepEqual(await p.evaluate(() => [app.engine.step,app._undoStack.length]),[1,1]);
  const edited = await model();
  // Both files still show what was recorded, and neither offers to resume.
  const inspect = async (f, dismiss) => {
    await open(f);
    const message = p.locator('#guard-message');
    await message.filter({hasText:'Model or seed differs'}).waitFor();
    const text = await message.textContent();
    assert.ok(text.includes(`Step ${f.at}: 3 → ${f.trial[f.at]}`),text);
    assert.ok(text.includes(`${f.tried[0].name} = ${f.tried[0].value}`),text);
    assert.equal(await confirm.isVisible(),false);
    await dismiss();
    await p.locator('#guard-overlay').waitFor({state:'hidden'});
    assert.equal(await model(),edited);
  };
  await inspect(saved,() => p.click('#guard-cancel'));
  assert.equal(await p.locator('#knob').isVisible(),false);
  await p.click('#try-change'); await ready();
  await inspect(second,() => p.keyboard.press('Escape'));

  // The captures keep their readings too. Pressing one says why it is not recalled.
  for (const f of [saved,second]) {
    await is(f,'aria-disabled',true);
    await is(f,'aria-current',false);
    const label = await kept(f).getAttribute('aria-label');
    assert.match(label,/other version of the model/);
    assert.ok(label.includes(`Tank 3 → ${f.trial[f.at]} at step ${f.at}`),label);
    await kept(f).press('Enter');
    assert.equal(await p.textContent('#knob-trail-said'),
      await kept(f).textContent() + ' is from another version of the model. Nothing changed');
    assert.equal(await p.inputValue('#knob-value'),'5');
    assert.equal(await p.locator('#knob-undo').isDisabled(),true);
  }
  assert.equal(await model(),edited);

  // Undo of the edit brings the matching model back: capture and file both work again.
  await p.click('#btn-undo'); await ready();
  const recovered = await model();
  for (const f of [saved,second]) await is(f,'aria-disabled',false);
  await kept(saved).click(); await ready();
  assert.equal(await p.inputValue('#knob-value'),'7');
  await is(saved,'aria-current',true);
  await resume(second);
  assert.equal(await model(),recovered);
  // With a finding open, the edit takes its mark away. What was staged is played on the new model.
  await p.click('#btn-redo'); await ready();
  await is(second,'aria-disabled',true);
  await is(second,'aria-current',false);
  assert.equal(await p.textContent('#knob-start'),'5');
  assert.equal(await p.inputValue('#knob-value'),'9');
  await p.click('#btn-undo'); await ready();
  await is(second,'aria-current',true);
  // Undo rebuilds nodes and can advance the allocator, not the actual node IDs.
  const restored = JSON.parse(await model()), expected = JSON.parse(recovered);
  delete restored[0]._idSeq;
  delete expected[0]._idSeq;
  delete restored[1].json._idSeq;
  delete expected[1].json._idSeq;
  assert.deepEqual(restored,expected);

  await p.click('#knob-close');
  await p.evaluate(() => { window.app.diagram.seed = 'different'; });
  const changed = await model();
  await open(saved);
  await p.locator('#guard-message').filter({hasText:'Model or seed differs'}).waitFor();
  assert.equal(await confirm.isVisible(),false);
  await p.click('#guard-cancel');
  assert.equal(await model(),changed);
};
