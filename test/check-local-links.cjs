'use strict';

module.exports = async function checkLocalLinks(page, assert) {
  await page.evaluate(() => {
    app._clearAll(); app._closeFeature();
    app.diagram.loadJSON(dslParse('economy v1\nvar Visits = series(step count; 0 42)\nregister Score = "Visits_count"'));
    app.engine.reset(); app.renderer.render(); app._commit();
  });
  const vars = '#diagram-rail [data-feature="vars"]';
  await page.click(vars);
  await page.getByRole('button', {name:'Block links and embeds'}).click();
  const blocked = () => page.evaluate(() => app.diagram.linksBlocked);
  assert(await blocked());
  await page.click('#btn-undo'); assert(!await blocked());
  await page.click('#btn-redo'); assert(await blocked());
  await page.click('#btn-file-menu');
  assert.equal(await page.textContent('#btn-share'), 'Share link blocked');
  assert.equal(await page.textContent('#btn-embed'), 'Embed code blocked');
  await page.keyboard.press('Escape');

  const checks = await page.evaluate(async () => {
    const d = app.diagram, encode = app._encodeDiagram, save = d.toJSON;
    const copy = app._copyText, oldFetch = window.fetch, oldPrompt = window.prompt;
    const copies = [], notices = [], toast = app._toast;
    let serializations = 0, requests = 0, prompts = 0;
    app._copyText = text => copies.push(text);
    app._toast = msg => notices.push(msg);
    window.fetch = async () => { requests++; throw new Error('Unexpected request'); };
    window.prompt = () => { prompts++; };
    try {
      d.toJSON = () => { serializations++; return save.call(d); };
      const payload = await app._encodeDiagram(), embed = await app._embedCode();
      await app._shareURL(); await app._copyEmbedCode();
      d.toJSON = save;
      const blockedCopies = copies.length;
      const id = [...d.nodes.keys()][0];
      app.editor._setSelection([id], id, 'node');
      app._copy(); app._saveComponent();
      const component = app._getComponents().at(-1);
      const local = JSON.parse(app._snapshot());
      d.customVars = [];
      const afterRemoval = await app._encodeDiagram();
      app._clearAll(); app._paste();
      const pasted = d.linksBlocked;
      app._clearAll(); app._insertComponent(component);
      const inserted = d.linksBlocked;
      d.loadJSON(local);
      const restored = d.linksBlocked && d.customVars[0].rows[0][1] === 42;
      d.loadJSON(dslParse('economy v1\npool Public'));
      await app._shareURL(); await app._copyEmbedCode();
      const normal = copies.length === 2 && /#[zd]=/.test(copies[0]) && copies[1].startsWith('<iframe');
      // A protection change during compression must also stop the final copy.
      app._encodeDiagram = async () => { d.meta.blockSharing = true; return 'd=test'; };
      await app._shareURL();
      return {payload, embed, afterRemoval, serializations, requests, prompts, blockedCopies, pasted,
        inserted, restored, normal, stopped: copies.length === 2, warned: notices[0]?.includes('blocked')};
    } finally {
      d.toJSON = save; app._encodeDiagram = encode; app._copyText = copy; app._toast = toast;
      window.fetch = oldFetch; window.prompt = oldPrompt;
    }
  });
  assert.deepEqual(checks, {payload:null, embed:null, afterRemoval:null, serializations:0, requests:0,
    prompts:0, blockedCopies:0, pasted:true, inserted:true, restored:true, normal:true, stopped:true, warned:true});
};
