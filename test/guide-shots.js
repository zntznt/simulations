#!/usr/bin/env node
// Takes the pictures for docs/GUIDE.md by following the guide in the real app, with
// clicks and typing only. If a step in the guide stops working, this fails.
// Run after a visual change, with the app served (default http://localhost:8080/):
//   node test/guide-shots.js            writes docs/img/*.webp (needs cwebp)
'use strict';
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const out = path.join(__dirname, '..', 'docs', 'img'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 })).newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.setItem('sim_seen_welcome', '1'); } catch (e) { /* blocked storage */ } });
  await page.goto(process.env.SMOKE_URL || 'http://localhost:8080/', { waitUntil: 'networkidle' });
  fs.mkdirSync(out, { recursive: true });
  const shot = async (name, clip) => {
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(400);
    const png = path.join(tmp, name + '.png');
    await page.screenshot({ path: png, ...(clip ? { clip } : {}) });
    execFileSync('cwebp', ['-quiet', '-q', '88', png, '-o', path.join(out, name + '.webp')]);
  };
  const field = label => page.locator('#props-content .prop-row', { has: page.locator(`label:text-is("${label}")`) }).locator('input, select').first();
  const fill = async (label, v) => { await field(label).fill(v); await field(label).press('Tab'); };
  const spot = { Truck: [300, 330], Shop: [520, 330], Sold: [740, 330] };
  const check = async (what, fn, arg) => { if (!await page.evaluate(fn, arg)) throw new Error('guide step failed: ' + what); };

  // 1. Place three nodes and name them.
  for (const [tool, name] of [['source', 'Truck'], ['pool', 'Shop'], ['drain', 'Sold']]) {
    await page.click(`[data-tool="place-${tool}"]`);
    await page.mouse.click(...spot[name]);
    await page.click('[data-tool="select"]');
    await page.mouse.click(...spot[name]);
    await fill('Label', name);
  }
  await check('three nodes', () => [...app.diagram.nodes.values()].map(n => n.label).join() === 'Truck,Shop,Sold');

  // 2. Connect them.
  for (const [a, b] of [['Truck', 'Shop'], ['Shop', 'Sold']]) {
    await page.keyboard.press('Escape');
    await page.click('[data-tool="connect-resource"]');
    await page.mouse.move(...spot[a]); await page.mouse.down();
    await page.mouse.move(...spot[b], { steps: 8 }); await page.mouse.up();
  }
  await page.click('[data-tool="select"]');
  await check('two wires', () => app.diagram.connections.size === 2);
  await shot('1-nodes', { x: 0, y: 0, width: 1280, height: 560 });

  // 3. Give it numbers: a parameter, a formula rate that arrives half the time, dice.
  await page.click('[data-feature="params"]');
  await page.click('#props-content button:has-text("+ Add parameter")');
  await page.locator('#props-content input[aria-label^="Name of parameter"]').fill('restock');
  await page.keyboard.press('Tab');
  await page.locator('#props-content input[aria-label="Value of restock"]').fill('2');
  await page.keyboard.press('Tab');
  await page.mouse.click(410, 345);
  await page.click('#props-content .var-chip:text-is("Formula")');
  await fill('Formula', 'restock');
  await fill('Chance %', '50');
  await shot('2-rate');
  await page.mouse.click(630, 345);
  await page.click('#props-content .var-chip:text-is("Dice")');
  await fill('Dice', '1d3');
  await page.mouse.click(...spot.Shop);
  await fill('Starting amount', '6');
  await check('numbers', () => { const [a, b] = app.diagram.connections.values(); return a.formula === 'restock' && a.chance === 50 && b.dice === '1d3' && [...app.diagram.nodes.values()][1].resources === 6; });

  // 4. Watch for an empty shelf, then run.
  await page.locator('#props-content .prop-row', { has: page.locator('label:text-is("Milestone")') }).locator('input').check();
  await page.locator('#props-content select[aria-label="Milestone operator"]').selectOption('<=');
  await page.locator('#props-content input[aria-label="Milestone value"]').fill('0');
  await page.keyboard.press('Tab');
  await page.mouse.click(520, 620);
  await page.locator('#props-content input[placeholder="random each run"]').fill('guide');
  await page.keyboard.press('Tab');
  await page.click('#step-counter');
  await page.fill('#run-steps-count', '24');
  await page.click('#run-steps-jump');
  await page.mouse.click(...spot.Shop);
  await page.locator('#props-content .props-sec:has-text("Milestone")').evaluate(e => e.scrollIntoView());
  await check('milestone reached', () => app.engine.markOf([...app.diagram.nodes.values()][1]).first !== null);
  await shot('3-run');

  // 5. Many runs.
  await page.click('#btn-analysis-menu');
  await page.click('#btn-batch');
  await page.fill('#mc-runs', '300'); await page.fill('#mc-steps', '50'); await page.fill('#mc-seed', 'guide');
  await page.click('#mc-run');
  await page.waitForSelector('#mc-marks');
  await page.locator('.mc-bands-head:has-text("Milestones")').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await shot('4-batch');

  // 6. Find the setting, and apply it.
  await page.fill('#mc-seek-target', '25'); await page.fill('#mc-seek-from', '1'); await page.fill('#mc-seek-to', '12');
  await page.click('#mc-seek-run');
  await page.waitForSelector('#mc-seek');
  await page.locator('#mc-seek-run').evaluate(e => e.scrollIntoView());
  await shot('5-find');
  await page.locator('.mc-seek-apply').last().click();
  await check('applied', () => app.diagram.params.restock > 2);
  await page.click('#mc-close');

  // The README's picture: a bundled example, running.
  await page.evaluate(() => { app._installTemplate(app._templates.find(t => t.name === 'Megafactory Line')); });
  await page.click('#btn-run');
  await page.waitForFunction(() => app.engine.step >= 24, null, { timeout: 60000 });
  await page.waitForTimeout(250);
  await shot('megafactory');
  if (errors.length) throw new Error(errors.join('\n'));
  await browser.close();
  for (const f of fs.readdirSync(out)) console.log(f, Math.round(fs.statSync(path.join(out, f)).size / 1024) + ' KB');
})().catch(e => { console.error(e); process.exit(1); });
