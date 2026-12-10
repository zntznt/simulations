// Fast layout report for the Library templates (the same check the smoke test
// runs). Needs the app served: node test/lint-examples.js [url] [name filter]
// Set V=1 to list every problem.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const url = process.argv[2] || 'http://localhost:8080/', only = process.argv[3] || '';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript(() => { localStorage.setItem('sim_seen_welcome', '1'); localStorage.setItem('sim_seen_tour', '1'); });
  await p.goto(url); await p.waitForFunction(() => window.app);
  await p.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'layout-lint.js'), 'utf8') });
  const res = await p.evaluate(only => app._templates.filter(t => t.name.includes(only)).map(t => {
    app._installTemplate(t); app.renderer.render(); return { name: t.name, ...window.__layoutLint() };
  }), only);
  let total = 0;
  for (const r of res) {
    total += r.problems.length;
    console.log(`${r.scale < 0.45 ? '!' : ' '} ${r.name}  scale=${r.scale}  problems=${r.problems.length}`);
    if (process.env.V) r.problems.forEach(x => console.log('     ' + x));
  }
  console.log('TOTAL', total); await b.close();
})();
