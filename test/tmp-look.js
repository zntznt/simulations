const pw = require('playwright');
(async () => { for (const n of (process.env.B || 'chromium,firefox').split(',')) { const br = await pw[n].launch(), errs = []; const pg = await (await br.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' })).newPage();
  pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => /error|warn/.test(m.type()) && errs.push(m.text().slice(0, 200)));
  await pg.addInitScript(() => localStorage.setItem('sim_seen_welcome', '1')); await pg.goto((process.env.U || 'http://127.0.0.1:8173/'), { waitUntil: 'networkidle' });
  for (const t of ['Megafactory Line', 'Auction Economy']) { await pg.evaluate(t => { app._installTemplate(app._templates.find(x => x.name === t)); app.renderer.render(); for (let i = 0; i < 20; i++) app.engine.doStep(); app.engine.run(); }, t);
    const f = await pg.evaluate(() => new Promise(z => { const d = []; let p = performance.now(); const go = q => { d.push(q - p); p = q; d.length < 240 ? requestAnimationFrame(go) : (d.sort((a, b) => a - b), z({ median: +d[120].toFixed(1), p95: +d[228].toFixed(1), worst: +d[239].toFixed(1) })); }; requestAnimationFrame(go); }));
    console.log(n, t, JSON.stringify(f)); await pg.screenshot({ path: `${process.argv[2]}/look-${n}-${t[0]}.png` }); await pg.evaluate(() => app.engine.stop()); }
  console.log(n, 'errors', errs); await br.close(); } })();
