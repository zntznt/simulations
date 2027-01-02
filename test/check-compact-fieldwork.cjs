'use strict';

module.exports = async function checkCompactFieldwork(p, assert) {
  const $ = id => p.locator('#'+id);
  const resize = (width,height) => p.setViewportSize({width,height});
  const ready = () => p.waitForFunction(() => app._knob && app._played());
  const nav = name => p.locator('#pocket-nav button[data-pocket-to="'+name+'"]');
  const panel = name => p.locator('#knob.wide.pocket[data-pocket="'+name+'"]').waitFor();
  const visit = async name => {
    await nav(name).click();
    await panel(name);
  };
  // selectOption and press alone do not catch clipped or covered controls.
  const hit = async target => {
    await target.waitFor();
    const blocked = await target.evaluate(el => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return el.contains(top) ? null : top?.outerHTML.slice(0,120) || 'outside viewport';
    });
    assert.equal(blocked,null,String(target)+' blocked by '+blocked);
  };
  const model = () => p.evaluate(() => JSON.stringify(app.diagram.toJSON()));

  await $('field-entry').click();
  await p.getByRole('button',{name:'Load Megafactory Line',exact:true}).click();
  await $('guard-confirm').click();
  const seed = p.getByRole('textbox',{name:'Run seed',exact:true});
  await seed.fill('perf');
  await seed.press('Enter');
  assert.equal(await p.evaluate(() => app.diagram.seed),'perf');
  const original = await model();

  await resize(999,720);
  await $('field-entry').click();
  await panel('play');
  await ready();
  await $('knob-steps').fill('80');
  await $('knob-steps').press('Enter');
  await ready();
  await hit($('knob-watch'));
  await $('knob-watch').selectOption({label:'Shipping'});
  await hit($('field-any'));
  await $('field-any').selectOption({label:'Circuit Lab, Consumes'});
  await ready();
  const range = $('knob-range');
  await hit(range);
  assert.equal(await range.inputValue(),'3');
  assert.ok(await $('field-first').isDisabled());
  const grip = await range.boundingBox();
  for (let i=0;i<3;i++) await range.press('ArrowRight');
  await ready();
  assert.equal(await range.inputValue(),'6');
  assert.deepEqual(await range.boundingBox(),grip);
  assert.equal(await $('field-step').inputValue(),'80');
  for (const id of ['field-ref','field-trial']) {
    await $(id).waitFor();
    assert.match(await $(id).innerText(),/\b46\b/);
  }
  await hit($('field-first'));
  await $('field-first').click();
  assert.equal(await $('field-step').inputValue(),'18');
  assert.notEqual(await $('field-delta').innerText(),'Δ 0');

  await visit('mix');
  await $('knob-add').selectOption({label:'Assembly Station, Process time'});
  await ready();
  await $('knob-held-list').locator('li').filter({hasText:'Assembly Station'}).waitFor();
  await visit('play');
  assert.equal(await range.inputValue(),'6');
  assert.equal(await $('field-step').inputValue(),'18');
  await $('lens-keep').click();
  await panel('evidence');
  await $('knob-lens').waitFor();
  await p.waitForFunction(() => app._knob.map && app._cellRuns().length === 25);
  const session = await p.evaluateHandle(() => app._knob);
  const state = () => p.evaluate(() => {
    const k = app._knob;
    return [app.diagram.nodes.get(k.watch).label,k.steps,k.value,k.lens?.step,
      [...k.tried.values()].map(x => x.value),app._cellRuns().length];
  });
  const expected = ['Shipping',80,6,18,[6],25];
  assert.deepEqual(await state(),expected);
  await visit('canvas');
  await visit('evidence');
  for (const [w,h,compact] of [[1000,720,false],[999,720,true],[1280,560,false],[1280,559,true]]) {
    await resize(w,h);
    await p.locator(compact ? '#knob.wide.pocket' : '#knob.wide:not(.pocket)').waitFor();
    assert.ok(await session.evaluate(k => k === app._knob),'session replaced at '+w+'×'+h);
    assert.deepEqual(await state(),expected);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (compact) {
      await hit($('pocket-exit'));
      await hit(nav('play'));
    }
  }
  await session.dispose();
  await visit('play');
  await $('pocket-exit').click();
  await p.locator('#knob.wide.pocket').waitFor({state:'hidden'});
  assert.equal(await model(),original);
  await resize(1280,720);
};
