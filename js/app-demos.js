// Built-in example diagrams.
//
// These methods were split out of app.js to keep the App class manageable.
// They are mixed onto App.prototype below, so every call site is unchanged
// (this._x(), window.app._x()). Load order in index.html: after app.js, which
// defines class App; the DOMContentLoaded handler that does `new App()` runs
// only after every sync <script> has executed, so the prototype is complete
// by construction time.

class AppDemos {
  // ── Example diagrams ──────────────────────────────────────────────────────
  //
  // Each demo is a self-contained systems model that produces genuinely
  // emergent behaviour — not just a wiring sampler. They lean on the engine's
  // formula rates, modifiers, registers, delays, queues, traders and coloured
  // resources, and each ships with a titled group, an explanatory note and an
  // on-canvas chart so it reads at a glance. Verified headlessly against the
  // engine before shipping; see the parameters on each for the tuned values.

  // Small builder helpers shared by the demos below.
  _demo() {
    const d = this.diagram;
    return {
      d,
      node: (type, x, y, label, f) => {
        const n = d.addNode(new MNode(type, x, y));
        if (label != null) n.label = label;
        if (f) f(n);
        return n;
      },
      res: (s, t, f) => { const c = d.addConnection(new MConnection(s.id, t.id)); if (f) f(c); return c; },
      st: (s, t, f) => { const c = d.addConnection(new MConnection(s.id, t.id, ConnectionType.STATE)); if (f) f(c); return c; },
      group: (x, y, w, h, label, color) => { const g = d.addGroup(new MGroup(x, y, w, h)); g.label = label; if (color) g.color = color; return g; },
      // h = 0 sizes the note to its text, using the renderer's own wrapping
      // (15 px a line plus padding), so no note is clipped or half empty.
      note: (x, y, w, h, text) => {
        const n = d.addNote(new MNote(x, y)); n.w = w; n.text = text;
        const cols = Math.max(8, Math.floor((w - 16) / 6.5));
        // Headless callers (the trace test) have no renderer; height never
        // affects a run, so a rough line count is fine there.
        const lines = this.renderer?._wrapNoteText
          ? this.renderer._wrapNoteText(text, cols).length
          : text.split('\n').reduce((k, l) => k + Math.max(1, Math.ceil(l.length / cols)), 0);
        n.h = h || lines * 15 + 24;
        return n;
      },
      chart: (x, y, w, h, label, ids) => { const c = d.addChart(new MChart(x, y)); c.w = w; c.h = h; c.label = label; c.nodeIds = ids; return c; },
    };
  }

  // 1 — PREDATOR & PREY: two coupled populations settle into a stable limit
  // cycle. Rabbits breed logistically; foxes eat rabbits and starve without
  // them. Tunable via the breedRate / carrying / hunt parameters.
  _demoEcosystem() {
    const b = this._demo();
    b.d.params = { breedRate: 0.45, carrying: 200, hunt: 0.008 };
    // Name the resource colors so panels show "Rabbits", not a raw hex code.
    b.d.resourceTypes = [{ name: 'Rabbits', color: '#7cb342' }, { name: 'Foxes', color: '#ef5350' }];
    b.group(250, 70, 880, 620, 'Predator–Prey Ecosystem', '#7cb342');

    const births = b.node(NodeType.REGISTER, 470, 165, 'births',
      n => { n.formula = 'Math.round(breedRate * prey * (1 - prey/carrying))'; });
    const rabbits = b.node(NodeType.POOL, 380, 340, 'Rabbits',
      n => { n.setCount(80, '#7cb342'); n.capacity = 500; });
    const foxes = b.node(NodeType.POOL, 760, 340, 'Foxes', n => n.setCount(20, '#ef5350'));

    b.st(rabbits, births, c => { c.variableName = 'prey'; c.label = 'prey'; c.labelT = 0.25; });
    b.st(births, rabbits, c => { c.modifier = true; c.modFactor = 1; c.label = 'breed'; c.labelT = 0.45; });
    b.st(foxes, rabbits, c => { c.variableName = 'pred'; c.label = 'pred'; });
    b.res(rabbits, foxes, c => { c.rateMode = RateMode.FORMULA; c.formula = 'hunt * prey * pred'; c.label = 'hunt'; });
    b.st(foxes, foxes, c => { c.modifier = true; c.modFactor = -0.28; c.label = 'starve'; });

    b.chart(290, 470, 500, 190, 'Populations: foxes peak after rabbits', [rabbits.id, foxes.id]);
    // State-space view of the same pair: the limit cycle draws itself as an
    // orbit (rabbits across, foxes up).
    const phase = b.chart(820, 470, 270, 190, 'Phase portrait: the loop is the cycle', [rabbits.id, foxes.id]);
    phase.chartType = 'phase';
    b.note(1170, 165, 250, 0,
      'Foxes eat rabbits; rabbits breed (slowing as they crowd their range); ' +
      'foxes starve without food.\n\nNo target was set, yet the two populations ' +
      'lock into a self-sustaining oscillation, foxes peaking just after rabbits. ' +
      'Press Run and watch the cycle.');
    this.renderer.render();
  }

  // 2 — EPIDEMIC (SIR): the textbook outbreak curve. Infections peak exactly as
  // the effective reproduction number Rₑ falls through 1 (herd immunity); the
  // run halts when the outbreak fades.
  _demoEpidemic() {
    const b = this._demo();
    b.d.params = { beta: 0.6, gamma: 0.18, N: 600 };
    b.group(240, 70, 840, 590, 'Epidemic (SIR Model)', '#ef5350');

    const reff = b.node(NodeType.REGISTER, 640, 165, 'Reff',
      n => { n.formula = '(beta/gamma) * S / N'; });
    const sus = b.node(NodeType.POOL, 380, 340, 'Susceptible', n => n.setCount(590, '#42a5f5'));
    const inf = b.node(NodeType.POOL, 640, 340, 'Infected', n => {
      n.setCount(10, '#ef5350');
      n.endEnabled = true; n.endOperator = '<='; n.endValue = 3;   // outbreak fades → halt
    });
    const rec = b.node(NodeType.POOL, 900, 340, 'Recovered', n => n.setCount(0, '#66bb6a'));

    b.res(sus, inf, c => { c.rateMode = RateMode.FORMULA; c.formula = 'beta * S * I / N'; c.label = 'infect'; });
    b.res(inf, rec, c => { c.rateMode = RateMode.FORMULA; c.formula = 'gamma * I'; c.label = 'recover'; });
    b.st(sus, reff, c => { c.variableName = 'S'; c.label = 'S'; });
    b.st(inf, sus, c => { c.variableName = 'I'; c.label = 'I'; });

    b.chart(330, 470, 660, 170, 'S / I / R: infections crest, then fade', [sus.id, inf.id, rec.id]);
    b.note(1120, 165, 250, 0,
      'Each infected person infects susceptibles at rate β·S·I/N and recovers at ' +
      'rate γ·I.\n\nWatch infections crest the instant Rₑ drops below 1, the herd-' +
      'immunity threshold. A slice of the population is never infected. ' +
      'Try raising beta in Parameters for a faster, taller peak.');
    this.renderer.render();
  }

  // 3 — SUPPLY CHAIN: a production pipeline. Ore is smelted 2:1 into ingots,
  // shipped through a 3-step delay, then sold. The first sale lands only after
  // the pipeline fills — visible latency, then steady throughput.
  _demoSupplyChain() {
    const b = this._demo();
    b.d.resourceTypes = [{ name: 'Ore', color: '#90a4ae', icon: 'ore' }, { name: 'Ingot', color: '#ffa726', icon: 'crate' }];
    b.group(170, 200, 1010, 220, 'Factory Supply Chain', '#ffa726');

    const mine = b.node(NodeType.SOURCE, 250, 310, 'Mine', n => { n.resourceColor = '#90a4ae'; });
    const ore = b.node(NodeType.POOL, 430, 310, 'Ore', n => { n.capacity = 12; });
    const smelter = b.node(NodeType.CONVERTER, 610, 310, 'Smelter',
      n => { n.inputAmount = 2; n.outputColor = '#ffa726'; });
    const ingots = b.node(NodeType.POOL, 790, 310, 'Ingots');
    const shipping = b.node(NodeType.DELAY, 960, 310, 'Shipping', n => { n.delay = 3; });
    const market = b.node(NodeType.DRAIN, 1120, 310, 'Market');

    b.res(mine, ore, c => { c.rate = 2; });
    b.res(ore, smelter, c => { c.rate = 2; c.label = '2 ore'; });
    b.res(smelter, ingots, c => { c.rate = 1; c.label = '1 ingot'; });
    b.res(ingots, shipping, c => { c.rate = 1; });
    b.res(shipping, market, c => { c.rate = 1; });

    b.chart(170, 460, 320, 180, 'Sold: nothing until the pipeline fills', [market.id]);
    b.chart(520, 460, 320, 180, 'Ore and ingots in stock', [ore.id, ingots.id]);
    b.note(880, 460, 300, 0,
      'The Smelter converts 2 ore → 1 ingot; Shipping is a 3-step delay before ' +
      'the Market buys.\n\nNothing sells until the pipeline fills. Then output ' +
      'holds steady at 1/step. Speed up the Mine and the Ore buffer (cap 12) ' +
      'backs up: a bottleneck.');
    this.renderer.render();
  }

  // 4 — BARTER ECONOMY: two towns each make one good and swap for the other
  // through a Trader (an atomic 2-grain ⇄ 2-timber exchange). Each storehouse
  // ends up holding BOTH colours — the barter made visible.
  _demoTradeNetwork() {
    const b = this._demo();
    b.d.resourceTypes = [{ name: 'Grain', color: '#fdd835', icon: 'leaf' }, { name: 'Timber', color: '#8d6e63', icon: 'log' }];
    b.group(220, 120, 770, 540, 'Barter Economy', '#8d6e63');

    const farm = b.node(NodeType.SOURCE, 300, 250, 'Farmland', n => { n.resourceColor = '#fdd835'; });
    const granary = b.node(NodeType.POOL, 510, 250, 'Granary', n => { n.capacity = 20; n.setCount(10, '#fdd835'); });
    const builders = b.node(NodeType.DRAIN, 770, 250, 'Builders');
    const forest = b.node(NodeType.SOURCE, 300, 530, 'Forest', n => { n.resourceColor = '#8d6e63'; });
    const yard = b.node(NodeType.POOL, 510, 530, 'Lumberyard', n => { n.capacity = 20; n.setCount(10, '#8d6e63'); });
    const sawmill = b.node(NodeType.DRAIN, 770, 530, 'Sawmill');
    const market = b.node(NodeType.TRADER, 640, 390, 'Market');

    b.res(farm, granary, c => { c.rate = 3; });
    b.res(forest, yard, c => { c.rate = 3; });
    // Trader: Granary pays 2 grain → Lumberyard pays 2 timber back.
    b.res(granary, market, c => { c.rate = 2; c.colorFilter = '#fdd835'; c.label = '2 grain'; });
    b.res(market, yard, c => { c.rate = 2; c.colorFilter = '#8d6e63'; c.label = '2 timber'; });
    // Each town consumes the good it imported.
    b.res(granary, builders, c => { c.rate = 2; c.colorFilter = '#8d6e63'; c.label = 'timber'; });
    b.res(yard, sawmill, c => { c.rate = 2; c.colorFilter = '#fdd835'; c.label = 'grain'; });

    b.note(1030, 120, 250, 0,
      'The Granary makes grain, the Lumberyard makes timber, but each needs the ' +
      "other.\n\nThe Market is a Trader: it swaps 2 grain for 2 timber atomically " +
      '(all-or-nothing). Imported goods are then consumed. Select a storehouse: ' +
      'it now holds BOTH colors, proof the barter flowed.');
    this.renderer.render();
  }

  // 5 — SERVICE DESK: a single-server queue with random (Poisson) arrivals.
  // When arrivals outpace the one server the line grows; when they ease it
  // clears — the M/D/1 queue behind every checkout and call centre.
  _demoQueue() {
    const b = this._demo();
    b.d.resourceTypes = [{ name: 'Customers', color: '#7c83ff', icon: 'person' }];
    b.group(260, 180, 600, 230, 'Single-Server Queue', '#7c83ff');

    const arrivals = b.node(NodeType.SOURCE, 360, 290, 'Arrivals', n => { n.resourceColor = '#7c83ff'; });
    const desk = b.node(NodeType.QUEUE, 560, 290, 'Service Desk', n => { n.processTime = 2; });
    const served = b.node(NodeType.DRAIN, 760, 290, 'Served');

    b.res(arrivals, desk, c => {
      c.rateMode = RateMode.DISTRIBUTION; c.distType = 'poisson'; c.distParam1 = 0.35; c.label = 'Poisson';
    });
    b.res(desk, served, c => { c.rate = 1; });

    const line = b.chart(260, 450, 600, 170, 'Customers waiting: the line builds and clears', [desk.id]);
    line.chartType = 'step';
    b.note(900, 180, 270, 0,
      'Customers arrive at random (Poisson, ~0.35/step); one server takes 2 steps ' +
      'each.\n\nThe line breathes, building when arrivals cluster, draining when ' +
      'they thin. Run it again for a different trace, or open Batch Analysis to ' +
      'see the distribution of queue lengths across many runs.');
    this.renderer.render();
  }

  // 6 — F2P MOBILE GAME ECONOMY: a full free-to-play live-ops loop. Energy
  // regenerates and is spent to clear levels (minting Gold + XP); a sqrt level
  // curve gates Elite content via an activator; a probabilistic gacha gate
  // splits loot boxes into rarity tiers; DAU is a birth-death process feeding
  // an IAP gem faucet. Faucets and sinks self-balance into clean limit cycles.
  _demoF2P() {
    const b = this._demo();
    b.d.params = {
      regenRate: 5,        // energy regenerated per step
      goldPerWin: 16,      // soft currency minted per level cleared
      xpPerWin: 11,        // xp minted per level cleared
      payerRate: 6,        // payers per 1000 DAU per step (IAP conversion)
      installRate: 70,     // gross new installs per acquisition pulse
      churnRate: 0.028,    // fraction of DAU that churns each step
    };

    // Resource palette — one distinct colour per economy type.
    const C_ENERGY='#42a5f5', C_GOLD='#fdd835', C_GEM='#ab47bc', C_XP='#26c6da';
    const C_COMMON='#90a4ae', C_RARE='#29b6f6', C_EPIC='#ba68c8', C_LEG='#ffa726';
    const C_WIN='#66bb6a', C_GEAR='#7e57c2', C_PLAYER='#26a69a', C_PASS='#ec407a';
    b.d.resourceTypes = [
      {name:'Energy',color:C_ENERGY,icon:'bolt'},{name:'Gold',color:C_GOLD,icon:'coin'},{name:'Gems',color:C_GEM,icon:'gem'},
      {name:'XP',color:C_XP,icon:'star'},{name:'Common',color:C_COMMON},{name:'Rare',color:C_RARE},
      {name:'Epic',color:C_EPIC},{name:'Legendary',color:C_LEG},{name:'Players',color:C_PLAYER,icon:'person'},
      {name:'Wins',color:C_WIN},{name:'Gear',color:C_GEAR,icon:'sword'},{name:'Pass XP',color:C_PASS},
    ];

    // ── GROUPS ────────────────────────────────────────────────────────────────
    // Two bands read left to right. Top: the core loop mints Wins, which fan out
    // into Gold, XP and Pass XP; each feeds its own progression row. Bottom:
    // players pay for Gems, Gems buy loot boxes, and the rarity drops climb back
    // up into account power. Columns sit 170 apart, rows 120 to 160.
    b.group(40,   40, 860, 600, 'Core loop',       '#42a5f5');
    b.group(940,  40, 580, 600, 'Progression',     '#26c6da');
    b.group(40,  680, 520, 480, 'Players and IAP', '#fdd835');
    b.group(600, 680, 920, 480, 'Gacha',           '#ab47bc');

    // ── CORE GAMEPLAY LOOP ──────────────────────────────────────────────────────
    // Energy regenerates over time and is spent to clear levels. Watch-an-ad gives a
    // stochastic energy refill (dice + chance) on top of passive regen.
    const regen  = b.node(NodeType.SOURCE,    120, 260, 'Stamina Regen', n=>{ n.resourceColor=C_ENERGY; });
    // Watching an ad is a player choice: an interactive node, fired by the
    // artificial player every 2 steps, so one template shows the Player panel.
    const adWatch= b.node(NodeType.SOURCE,    120, 420, 'Watch Ad',      n=>{ n.resourceColor=C_ENERGY; n.activation=ActivationMode.INTERACTIVE; });
    const energy = b.node(NodeType.POOL,      290, 260, 'Energy', n=>{ n.setCount(40, C_ENERGY); n.capacity=40; });
    const play   = b.node(NodeType.CONVERTER, 460, 260, 'Play Level', n=>{ n.inputAmount=6; n.outputColor=C_WIN; });
    const wins   = b.node(NodeType.POOL,      630, 260, 'Levels Cleared', n=>{ n.capacity=999999; });

    b.res(regen,  energy, c=>{ c.rateMode=RateMode.FORMULA; c.formula='regenRate'; c.label='+regen'; });
    b.res(adWatch,energy, c=>{ c.rateMode=RateMode.DICE; c.dice='1d6'; c.chance=40; });
    b.d.aiPlayer = { enabled: true, rules: [{ nodeId: adWatch.id, mode: 'interval', every: 2, condVar: '', condOp: '>=', condValue: 0 }] };
    b.res(energy, play,   c=>{ c.rate=6; c.label='6 energy'; });
    b.res(play,   wins,   c=>{ c.rate=1; c.label='clear'; });

    // Faucets: each cleared level mints Gold + XP (delta modifiers off the win count).
    // Modifier pills show the formula, not the label; the labels stay only because
    // a state label also publishes a variable, and the seeded trace test pins them.
    const gold = b.node(NodeType.POOL, 800, 400, 'Gold', n=>{ n.setCount(80, C_GOLD); n.capacity=999999; });
    const xp   = b.node(NodeType.POOL, 800, 260, 'XP',   n=>{ n.setCount(0,  C_XP);   n.capacity=999999; });
    b.st(wins, gold, c=>{ c.modifier=true; c.modMode='delta'; c.modFormula='goldPerWin'; c.label='+gold/win'; c.labelT=0.6; });
    b.st(wins, xp,   c=>{ c.modifier=true; c.modMode='delta'; c.modFormula='xpPerWin';   c.label='+xp/win'; });

    // Win-streak register (informational): each win adds, drives nothing harmful.
    const streak = b.node(NodeType.REGISTER, 630, 420, 'streak', n=>{ n.formula='min(20, floor(winCount/3))'; });
    b.st(wins, streak, c=>{ c.variableName='winCount'; c.labelT=0.45; });

    // ── PROGRESSION & CONTENT ───────────────────────────────────────────────────
    // XP → Level on a rising sqrt curve. Level gates Elite content via an activator.
    const level = b.node(NodeType.REGISTER, 1020, 260, 'level', n=>{ n.formula='floor( sqrt(xpTotal / 60) ) + 1'; });
    b.st(xp, level, c=>{ c.variableName='xpTotal'; });

    // Account power: derived from rarity holdings + gear (the strength meta-metric).
    const power = b.node(NodeType.REGISTER, 1360, 400, 'power',
      n=>{ n.formula='cCommon + cRare*4 + cEpic*16 + cLeg*64 + gearTiers*40 + eliteHeld*8'; });

    // Elite content unlocks at level >= 4: energy spills into an Elite reserve, a
    // gated Elite converter mints high-tier loot.
    const eliteEnergy = b.node(NodeType.POOL,      1020, 140, 'Elite Energy', n=>{ n.setCount(0,C_ENERGY); n.capacity=60; });
    const eliteRun    = b.node(NodeType.CONVERTER, 1190, 140, 'Elite Stage',  n=>{ n.inputAmount=8; n.outputColor=C_LEG; });
    const eliteLoot   = b.node(NodeType.POOL,      1360, 140, 'Elite Loot',   n=>{ n.capacity=999999; });
    // The spill arcs over the core row into the Elite row.
    b.res(energy, eliteEnergy, c=>{ c.rate=3; c.condEnabled=true; c.condRefMode='variable'; c.condVariable='level'; c.condOperator='>='; c.condValue=4; c.label='spill'; c.cpDy=-70; c.labelT=0.55; });
    b.res(eliteEnergy, eliteRun, c=>{ c.rate=8; c.label='8 energy'; });
    b.res(eliteRun,    eliteLoot,c=>{ c.rate=2; c.label='loot'; });
    b.st(level, eliteRun, c=>{ c.activator=true; c.actOperator='>='; c.actValue=4; c.label='Lv>=4'; });
    b.st(eliteLoot, power, c=>{ c.variableName='eliteHeld'; });

    // Battle Pass: every win contributes XP to a pass tier (capped register).
    const passXP  = b.node(NodeType.POOL,      800, 540, 'Pass XP', n=>{ n.setCount(0,C_PASS); n.capacity=999999; });
    const passTier= b.node(NodeType.REGISTER,  1020, 540, 'passTier', n=>{ n.formula='min(30, floor(passPts/40))'; });
    b.st(wins, passXP, c=>{ c.modifier=true; c.modMode='delta'; c.modFactor=10; c.label='+10/win'; });
    b.st(passXP, passTier, c=>{ c.variableName='passPts'; });

    // ── GACHA / LOOT BOXES ──────────────────────────────────────────────────────
    // Gems buy pull tickets; a box-open DELAY then a probabilistic GATE split each
    // box into rarity tiers (70/22/7/1%).
    const gems     = b.node(NodeType.POOL,  680, 925, 'Gems', n=>{ n.setCount(50, C_GEM); n.capacity=9999; });
    const pullBuf  = b.node(NodeType.POOL,  840, 925, 'Pull Tickets', n=>{ n.setCount(0, C_COMMON); n.capacity=400; });
    const openBox  = b.node(NodeType.DELAY, 1000, 925, 'Open Box', n=>{ n.delay=2; });
    const pullGate = b.node(NodeType.GATE,  1160, 925, 'Rarity Roll', n=>{ n.gateMode='probabilistic'; });
    b.res(gems,    pullBuf, c=>{ c.rate=2; c.label='spend'; });
    b.res(pullBuf, openBox, c=>{ c.rate=2; c.label='open'; });
    b.res(openBox, pullGate,c=>{ c.rate=4; c.label='roll'; });

    const common = b.node(NodeType.POOL, 1360,  760, 'Common',    n=>{ n.capacity=999999; });
    const rare   = b.node(NodeType.POOL, 1360,  870, 'Rare',      n=>{ n.capacity=999999; });
    const epic   = b.node(NodeType.POOL, 1360,  980, 'Epic',      n=>{ n.capacity=999999; });
    const legend = b.node(NodeType.POOL, 1360, 1090, 'Legendary', n=>{ n.setCount(0,C_LEG); n.capacity=999999; });
    // The gate pills show the computed share, so the connections carry no label.
    b.res(pullGate, common, c=>{ c.weight=70; });
    b.res(pullGate, rare,   c=>{ c.weight=22; });
    b.res(pullGate, epic,   c=>{ c.weight=7; });
    b.res(pullGate, legend, c=>{ c.weight=1; });

    // Publish rarity holdings to the power register. Common runs straight up;
    // the rest bow out to the right so they do not stack on it.
    b.st(common, power, c=>{ c.variableName='cCommon'; c.labelT=0.6; });
    b.st(rare,   power, c=>{ c.variableName='cRare'; c.cpDx=110; c.labelT=0.3; });
    b.st(epic,   power, c=>{ c.variableName='cEpic'; c.cpDx=130; c.labelT=0.25; });
    b.st(legend, power, c=>{ c.variableName='cLeg'; c.cpDx=150; c.labelT=0.2; });

    // Dust sink: duplicate Commons get salvaged (a drain) once a stockpile builds.
    const dust = b.node(NodeType.DRAIN, 1160, 760, 'Salvage Dust');
    b.res(common, dust, c=>{ c.rate=2; c.condEnabled=true; c.condOperator='>'; c.condValue=40; c.label='salvage'; });

    // ── ECONOMY · RETENTION · IAP ────────────────────────────────────────────────
    // Gold sink: a crafting converter spends gold into Gear Tiers (account power).
    const craft = b.node(NodeType.CONVERTER, 1020, 400, 'Crafting', n=>{ n.inputAmount=24; n.outputColor=C_GEAR; });
    const gear  = b.node(NodeType.POOL,      1190, 400, 'Gear Tiers', n=>{ n.setCount(0,C_GEAR); n.capacity=999; });
    b.res(gold,  craft, c=>{ c.rate=24; c.condEnabled=true; c.condOperator='>='; c.condValue=120; c.label='24'; });
    b.res(craft, gear,  c=>{ c.rate=1; c.label='+gear'; });
    b.st(gear, power, c=>{ c.variableName='gearTiers'; });

    // Active players (DAU) as a birth–death process: new installs pulse in (scaled
    // by content depth = level), churn drains a fraction each step → it stabilises.
    const installs = b.node(NodeType.SOURCE, 120, 800, 'New Installs', n=>{ n.resourceColor=C_PLAYER; });
    const dau      = b.node(NodeType.POOL,   300, 800, 'Active Players', n=>{ n.setCount(700,C_PLAYER); n.capacity=8000; });
    const churn    = b.node(NodeType.DRAIN,  480, 800, 'Churned');
    b.res(installs, dau, c=>{ c.rateMode=RateMode.FORMULA; c.formula='round(installRate * (1 + level/6))'; c.interval=3; c.label='installs'; });
    b.res(dau, churn, c=>{ c.rateMode=RateMode.FORMULA; c.formula='round(dauVal * churnRate)'; c.label='churn'; });
    b.st(dau, dau, c=>{ c.variableName='dauVal'; });

    // IAP: a small % of DAU convert and pay → buy Gems (faucet scaled by DAU).
    const iap = b.node(NodeType.SOURCE, 480, 925, 'IAP Shop', n=>{ n.resourceColor=C_GEM; });
    b.res(iap, gems, c=>{ c.rateMode=RateMode.FORMULA; c.formula='round(dauVal * payerRate / 1000)'; c.label='IAP'; });

    // Whale sink: high spenders burn surplus gems on cosmetics (a self-regulating
    // formula drain), keeping gems cycling around a setpoint instead of exploding.
    const skins = b.node(NodeType.DRAIN, 680, 1090, 'Cosmetic Skins');
    b.res(gems, skins, c=>{ c.rateMode=RateMode.FORMULA; c.formula='round((gemBal-30) * 0.5)'; c.condEnabled=true; c.condRefMode='variable'; c.condVariable='gemBal'; c.condOperator='>'; c.condValue=30; c.label='whale'; c.cpDx=-40; c.labelT=0.4; });
    b.st(gems, skins, c=>{ c.variableName='gemBal'; c.cpDx=40; c.labelT=0.8; });

    // Daily login retention pulse: returning players top up gems.
    const login = b.node(NodeType.SOURCE, 480, 1060, 'Daily Login', n=>{ n.resourceColor=C_GEM; });
    b.res(login, gems,  c=>{ c.rate=10; c.interval=7; c.label='+10'; c.labelT=0.25; });

    // ── CHARTS & NOTES ──────────────────────────────────────────────────────────
    b.note(80, 80, 400, 99,
      'Watch Energy start full at 40 and drain as levels are played. Each win mints ' +
      'Gold, XP and Pass XP. Crafting spends Gold in bites of 24, so Gold saws up ' +
      'and down. At Level 4 energy spills into the Elite Stage. Try regenRate or goldPerWin.');
    b.chart(80, 490, 230, 120, 'Energy drains to its floor', [energy.id]);
    b.chart(330, 490, 230, 120, 'Gold saws as Crafting spends', [gold.id]);
    b.chart(1090, 480, 230, 130, 'Level climbs; Elite opens at 4', [level.id]);
    b.note(640, 720, 420, 84,
      'Gems buy pulls. Each box opens after 2 steps and rolls 70/22/7/1%. Above 30 ' +
      'Gems, whales spend half the surplus on skins, so Gems hover near a setpoint. ' +
      'Surplus Commons salvage to Dust.');
    b.chart(780, 1000, 320, 130, 'Rare drops pile up, Legendaries trickle', [rare.id, epic.id, legend.id]);
    b.chart(80, 870, 330, 120, 'Active players level off', [dau.id]);
    b.note(80, 1010, 330, 114,
      'Installs pulse in every 3 steps and grow with Level. Churn removes 2.8% a ' +
      'step, so players settle where the two meet. A share of players pay, which ' +
      'mints Gems. Try churnRate or payerRate.');
    this.renderer.render();
  }

  // 7 — CIVILIZATION EMPIRE: a 4X economy in one diagram. Food sets a carrying
  // capacity; Population grows logistically toward it (throttled by Happiness).
  // Production builds Granaries/Libraries/Markets/Theaters; accumulated Science
  // trips four tech activators in sequence (irrigation, drama, banking,
  // university), each compounding a yield. Theaters stay locked until Drama.
  _demoCiv() {
    const b = this._demo();
    // ───────────────────────── COLOURS & RESOURCE TYPES ─────────────────────────
    const C = { food:'#7cb342', prod:'#ff8a3d', gold:'#fdd835', sci:'#42a5f5', cult:'#ab47bc', pop:'#e0e0e0' };
    b.d.resourceTypes = [
      { name:'Food', color:C.food, icon:'leaf' }, { name:'Production', color:C.prod, icon:'crate' },
      { name:'Gold', color:C.gold, icon:'coin' }, { name:'Science', color:C.sci, icon:'potion' },
      { name:'Culture', color:C.cult, icon:'star' }, { name:'Citizens', color:C.pop, icon:'person' },
    ];
    // Tunable empire constants (edit live in the Parameters panel).
    b.d.params = {
      growthK: 0.12,      // logistic birth coefficient
      famine: 0.18,       // starvation decay coefficient
      foodPerPop: 2,      // food each citizen eats / step
      techFarm: 110,      // Science to unlock Irrigation
      techDramaT: 320,    // Science to unlock Drama (enables Theaters)
      techBank: 1200,     // Science to unlock Banking
      techUni: 3500,      // Science to unlock University
      happyBase: 14,      // baseline happiness
    };

    // ───────────────────────── GROUPS ─────────────────────────
    // Left column: the people and the hammers they produce. Right column: what
    // the buildings pay into. Each building row lines up with the yield register
    // it feeds, so every building line runs straight across. Columns on a
    // 160/200 grid, rows 110 to 140 apart.
    b.group(40,  140, 680, 460, 'Population and food',     '#7cb342');
    b.group(760, 140, 640, 460, 'Science and tech',        '#42a5f5');
    b.group(40,  640, 680, 520, 'Production and buildings', '#ff8a3d');
    b.group(760, 640, 640, 520, 'Gold and culture',        '#fdd835');

    // ───────────────────────── POPULATION (logistic) ─────────────────────────
    // Food surplus sets the carrying capacity the land can feed.
    const carry = b.node(NodeType.REGISTER, 280, 380, 'capacity',
      n => { n.formula = 'max(4, round(foodStock / foodPerPop) + 4)'; });
    // Logistic births — grow toward capacity, gated off when happiness <= 0.
    const births = b.node(NodeType.REGISTER, 120, 520, 'births',
      n => { n.formula = 'happy > 0 ? round(growthK * pop * (1 - pop/capacity)) : 0'; });
    // Famine deaths when the granary store is empty.
    const deaths = b.node(NodeType.REGISTER, 480, 520, 'deaths',
      n => { n.formula = 'foodStock <= 0 ? max(1, round(famine * pop)) : 0'; });

    const population = b.node(NodeType.POOL, 280, 520, 'Population',
      n => { n.setCount(6, C.pop); n.capacity = 400; });
    const foodStore = b.node(NodeType.POOL, 280, 240, 'Granary Store',
      n => { n.setCount(10, C.food); n.capacity = 300; });

    b.st(population, carry,  c => { c.variableName = 'pop'; });
    b.st(foodStore,  carry,  c => { c.variableName = 'foodStock'; });
    b.st(births, population, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor =  1; c.label = 'Δ grow'; });
    b.st(deaths, population, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -1; c.label = 'Δ famine'; });

    // ───────────────────────── FOOD ECONOMY ─────────────────────────
    const farmland = b.node(NodeType.SOURCE, 120, 240, 'Farmland', n => { n.resourceColor = C.food; });
    // Harvest scales with workers; Irrigation tech adds a big multiplier and
    // each Granary adds 3 (it used to be wired in but never read).
    const foodYield = b.node(NodeType.REGISTER, 640, 380, 'foodYield',
      n => { n.formula = 'round(pop * 1.4) + irrigation * round(pop * 0.8) + granaries * 3 + 4'; });
    b.res(farmland, foodStore, c => { c.rateMode = RateMode.FORMULA; c.formula = 'foodYield'; c.label = 'harvest'; });
    const eat = b.node(NodeType.DRAIN, 480, 240, 'Consumption');
    b.res(foodStore, eat, c => { c.rateMode = RateMode.FORMULA; c.formula = 'round(pop * foodPerPop)'; c.label = 'eat'; });

    // ───────────────────────── PRODUCTION (hammers) ─────────────────────────
    const workshop = b.node(NodeType.SOURCE, 120, 905, 'Workshops', n => { n.resourceColor = C.prod; });
    const prodYield = b.node(NodeType.REGISTER, 120, 740, 'prodYield', n => { n.formula = 'round(pop * 1.0) + 2'; });
    const hammers = b.node(NodeType.POOL, 260, 905, 'Production', n => { n.setCount(0, C.prod); n.capacity = 60; });
    b.res(workshop, hammers, c => { c.rateMode = RateMode.FORMULA; c.formula = 'prodYield'; c.label = 'hammers'; });

    // BUILDINGS — converters that turn Production into building levels. Each hammer
    // feed is GATED by a condition on its level variable so it stops pushing once
    // the line is maxed (no useless pile-up in the converter). The pill shows the
    // rate and the condition, so the feeds carry no label of their own.
    const buildGranary = b.node(NodeType.CONVERTER, 480, 740, 'Build Granary', n => { n.inputAmount = 14; n.outputColor = C.food; });
    const granaryLvl   = b.node(NodeType.POOL,      640, 740, 'Granaries',     n => { n.setCount(0, C.food); n.capacity = 5; });
    b.res(hammers, buildGranary, c => { c.rate = 4; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'granaries'; c.condOperator = '<'; c.condValue = 5; c.labelT = 0.45; });
    b.res(buildGranary, granaryLvl, c => { c.rate = 1; });

    const buildLibrary = b.node(NodeType.CONVERTER, 480, 850, 'Build Library', n => { n.inputAmount = 18; n.outputColor = C.sci; });
    const libraryLvl   = b.node(NodeType.POOL,      640, 850, 'Libraries',     n => { n.setCount(0, C.sci); n.capacity = 5; });
    b.res(hammers, buildLibrary, c => { c.rate = 3; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'libraries'; c.condOperator = '<'; c.condValue = 5; c.labelT = 0.45; });
    b.res(buildLibrary, libraryLvl, c => { c.rate = 1; });

    const buildMarket = b.node(NodeType.CONVERTER, 480, 960, 'Build Market', n => { n.inputAmount = 16; n.outputColor = C.gold; });
    const marketLvl   = b.node(NodeType.POOL,      640, 960, 'Markets',      n => { n.setCount(0, C.gold); n.capacity = 5; });
    b.res(hammers, buildMarket, c => { c.rate = 3; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'markets'; c.condOperator = '<'; c.condValue = 5; c.labelT = 0.45; });
    b.res(buildMarket, marketLvl, c => { c.rate = 1; });

    // Theaters: gated TWICE — a level cap condition AND a Drama-tech activator.
    const buildTheater = b.node(NodeType.CONVERTER, 480, 1070, 'Build Theater', n => { n.inputAmount = 20; n.outputColor = C.cult; });
    const theaterLvl   = b.node(NodeType.POOL,      640, 1070, 'Theaters',      n => { n.setCount(0, C.cult); n.capacity = 5; });
    b.res(hammers, buildTheater, c => { c.rate = 2; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'theaters'; c.condOperator = '<'; c.condValue = 5; c.labelT = 0.45; });
    b.res(buildTheater, theaterLvl, c => { c.rate = 1; });

    // Publish building levels. Variables are global, so the target is only for
    // the reader: each line is re-aimed below at the register that reads it,
    // once that register exists (creation order is kept for seeded traces).
    const pubGranary = b.st(granaryLvl, foodYield, c => { c.variableName = 'granaries'; });
    const pubLibrary = b.st(libraryLvl, foodYield, c => { c.variableName = 'libraries'; });
    const pubMarket  = b.st(marketLvl,  foodYield, c => { c.variableName = 'markets'; });
    const pubTheater = b.st(theaterLvl, foodYield, c => { c.variableName = 'theaters'; });

    // ───────────────────────── SCIENCE & TECH TREE ─────────────────────────
    // One row reads rate register, source, stock; the techs stack to its right.
    const sciSource = b.node(NodeType.SOURCE, 1000, 360, 'Scholars', n => { n.resourceColor = C.sci; });
    // Science output rises with population & libraries; University tech adds a big bonus.
    const sciRate = b.node(NodeType.REGISTER, 840, 360, 'science_rate',
      n => { n.formula = 'round(pop * 0.6) + libraries * 3 + university * round(pop*0.5) + 1'; });
    const research = b.node(NodeType.POOL, 1160, 360, 'Research', n => { n.setCount(0, C.sci); n.capacity = 100000; });
    b.res(sciSource, research, c => { c.rateMode = RateMode.FORMULA; c.formula = 'science_rate'; c.label = 'science'; });
    b.st(research, sciRate, c => { c.variableName = 'sciTotal'; c.cpDy = -90; });

    // Four techs flip from 0->1 as accumulated Research crosses each threshold.
    const techIrrigation = b.node(NodeType.REGISTER, 1320, 210, 'irrigation', n => { n.formula = 'sciTotal >= techFarm ? 1 : 0'; });
    const techDrama      = b.node(NodeType.REGISTER, 1320, 315, 'drama',      n => { n.formula = 'sciTotal >= techDramaT ? 1 : 0'; });
    const techBanking    = b.node(NodeType.REGISTER, 1320, 420, 'banking',    n => { n.formula = 'sciTotal >= techBank ? 1 : 0'; });
    const techUniversity = b.node(NodeType.REGISTER, 1320, 525, 'university', n => { n.formula = 'sciTotal >= techUni ? 1 : 0'; });

    // ───────────────────────── GOLD & TREASURY ─────────────────────────
    const mint = b.node(NodeType.SOURCE, 1000, 960, 'Trade', n => { n.resourceColor = C.gold; });
    // Income from population & markets; Banking tech compounds market income.
    const goldRate = b.node(NodeType.REGISTER, 840, 960, 'goldRate',
      n => { n.formula = 'round(pop * 0.5) + markets * 4 + banking * markets * 3 + 2'; });
    const treasury = b.node(NodeType.POOL, 1160, 960, 'Treasury', n => { n.setCount(20, C.gold); n.capacity = 600; });
    b.res(mint, treasury, c => { c.rateMode = RateMode.FORMULA; c.formula = 'goldRate'; c.label = 'income'; });
    const upkeep = b.node(NodeType.DRAIN, 1320, 960, 'Upkeep');
    b.res(treasury, upkeep, c => { c.rateMode = RateMode.FORMULA; c.formula = 'round(pop * 0.3) + granaries + libraries + markets + theaters'; c.label = 'upkeep'; });
    b.st(treasury, goldRate, c => { c.variableName = 'gold'; c.cpDy = -90; });

    // ───────────────────────── CULTURE & HAPPINESS ─────────────────────────
    const cultSource = b.node(NodeType.SOURCE, 1000, 1070, 'Artisans', n => { n.resourceColor = C.cult; });
    const cultRate = b.node(NodeType.REGISTER, 840, 1070, 'cultRate', n => { n.formula = 'theaters * 3 + round(pop*0.2) + 1'; });
    const culture = b.node(NodeType.POOL, 1160, 1070, 'Culture', n => { n.setCount(0, C.cult); n.capacity = 100000; });
    b.res(cultSource, culture, c => { c.rateMode = RateMode.FORMULA; c.formula = 'cultRate'; c.label = 'culture'; });

    // Happiness: base + theaters + food surplus − crowding. Throttles births.
    const happiness = b.node(NodeType.REGISTER, 640, 240, 'happy',
      n => { n.formula = 'happyBase + theaters*3 + (foodStock > pop ? 4 : 0) - round(pop * 0.18)'; });

    // TECH ACTIVATOR: amphitheaters cannot be built until Drama is researched.
    // It runs right, down the outside edge and along the bottom, so it never
    // crosses a node.
    b.st(techDrama, buildTheater, c => {
      c.activator = true; c.actOperator = '>='; c.actValue = 1; c.label = '⊢ drama';
      c.pathStyle = 'ortho'; c.waypoints = [{ x: 1440, y: 315 }, { x: 1440, y: 1140 }, { x: 400, y: 1140 }, { x: 400, y: 1070 }];
      c.labelT = 0.2;
    });

    // Point each building line at the register that reads it.
    pubLibrary.targetId = sciRate.id;
    pubMarket.targetId  = goldRate.id;
    pubTheater.targetId = cultRate.id;

    // ───────────────────────── CHARTS & NOTES ─────────────────────────
    b.note(40, 56, 680, 54,
      'A turn-based empire as one economy. Watch Population follow an S-curve as food ' +
      'sets its capacity, and Research trip four techs in turn. Try growthK or the tech thresholds.');
    b.chart(350, 310, 230, 150, 'Population: an S-curve', [population.id]);
    b.note(790, 180, 440, 69,
      'Research piles up and each tech flips from 0 to 1 at its threshold. Irrigation ' +
      'lifts food, Drama opens Theaters, Banking boosts market gold and University ' +
      'boosts science.');
    b.chart(830, 440, 400, 130, 'Techs unlock one by one', [techIrrigation.id, techDrama.id, techBanking.id, techUniversity.id]);
    b.chart(790, 690, 440, 140, 'Gold and culture income per step', [goldRate.id, cultRate.id]);
    this.renderer.render();
  }

  // 8 — MEGAFACTORY LINE: a 4-tier automated factory (raw extraction →
  // smelting → components → final assembly/shipping). Iron & copper mines are
  // finite; coal fuels smelters via an activator. A deliberate bottleneck (a
  // tiny Circuit buffer drained by a slow Assembly queue) pins at capacity and
  // backs the line up — gears & wire pile to their caps while widgets starve.
  _demoFactory() {
    const b = this._demo();
    // 4 tiers, left to right: raw extraction -> smelting -> components -> final
    // assembly/shipping. Iron & copper ore are FINITE (mines deplete). Coal fuels
    // the smelters through an activator. A deliberate BOTTLENECK (tiny Circuit
    // buffer drained by a slow Assembly queue) pins at capacity and backs the line
    // up: gears & wire pile up upstream while the widget line stays starved.
    const C = {
      ironOre:'#90a4ae', copperOre:'#bf6a3a', coal:'#37474f',
      ironPlate:'#cfd8dc', copperPlate:'#ff8a65',
      gear:'#8d6e63', wire:'#fdd835', circuit:'#66bb6a',
      steel:'#78909c', frame:'#5c6bc0', widget:'#42a5f5', scrap:'#ef5350',
    };
    b.d.resourceTypes = [
      { name:'Iron Ore', color:C.ironOre }, { name:'Copper Ore', color:C.copperOre },
      { name:'Coal', color:C.coal }, { name:'Iron Plate', color:C.ironPlate },
      { name:'Copper Plate', color:C.copperPlate }, { name:'Gear', color:C.gear },
      { name:'Wire', color:C.wire }, { name:'Circuit', color:C.circuit },
      { name:'Steel Beam', color:C.steel }, { name:'Frame', color:C.frame },
      { name:'Widget', color:C.widget }, { name:'Scrap', color:C.scrap },
    ];
    b.d.params = { ironYield:9, copperYield:4 };

    // ───── Tier bands ─────
    b.group(70, 210, 280, 440, 'Tier 0 · Raw Extraction', '#78909c');
    b.group(390, 210, 420, 440, 'Tier 1 · Smelting', '#ffa726');
    b.group(850, 50, 620, 600, 'Tier 2 · Component Assembly', '#66bb6a');
    b.group(530, 690, 940, 320, 'Tier 3 · Final Assembly & Shipping', '#42a5f5');

    // ===================== TIER 0 — RAW EXTRACTION =====================
    // Finite iron & copper mines + an infinite coal seam feeding ore buffers.
    const ironMine = b.node(NodeType.SOURCE, 140, 580, 'Iron Mine', n=>{ n.resourceColor=C.ironOre; n.limited=true; n.setCount(1400, C.ironOre); });
    const copperMine = b.node(NodeType.SOURCE, 140, 300, 'Copper Mine', n=>{ n.resourceColor=C.copperOre; n.limited=true; n.setCount(800, C.copperOre); });
    const coalSeam = b.node(NodeType.SOURCE, 140, 440, 'Coal Seam', n=>{ n.resourceColor=C.coal; });

    const ironOreBuf = b.node(NodeType.POOL, 280, 580, 'Iron Ore', n=>{ n.capacity=30; n.setCount(10, C.ironOre); });
    const copperOreBuf = b.node(NodeType.POOL, 280, 300, 'Copper Ore', n=>{ n.capacity=24; n.setCount(10, C.copperOre); });
    const coalBuf = b.node(NodeType.POOL, 280, 440, 'Coal Stock', n=>{ n.capacity=40; n.setCount(20, C.coal); });

    b.res(ironMine, ironOreBuf, c=>{ c.rateMode=RateMode.FORMULA; c.formula='ironYield'; c.label='extract'; });
    b.res(copperMine, copperOreBuf, c=>{ c.rateMode=RateMode.FORMULA; c.formula='copperYield'; c.label='extract'; });
    b.res(coalSeam, coalBuf, c=>{ c.rate=3; c.label='dig'; });

    // ===================== TIER 1 — SMELTING =====================
    // 2 ore -> 1 plate. Smelters fire only while the burner holds fuel (activator).
    // Belt DELAYS (conveyor transit) sit between smelter and plate buffer.
    const burner = b.node(NodeType.POOL, 600, 440, 'Burner Fuel', n=>{ n.capacity=14; n.setCount(6, C.coal); });
    b.res(coalBuf, burner, c=>{ c.rate=2; c.label='stoke'; });
    // Steady fuel burn each step (the furnaces consume coal as they run).
    b.st(burner, burner, c=>{ c.modifier=true; c.modMode='step'; c.modFactor=-1; c.label='burn'; });

    // Converters carry a small working buffer (capacity) so a blocked output
    // backs pressure UP the line instead of letting the machine hoard input.
    const ironSmelter = b.node(NodeType.CONVERTER, 460, 580, 'Iron Smelter', n=>{ n.inputAmount=2; n.outputColor=C.ironPlate; n.capacity=8; });
    const copperSmelter = b.node(NodeType.CONVERTER, 460, 300, 'Copper Smelter', n=>{ n.inputAmount=2; n.outputColor=C.copperPlate; n.capacity=8; });
    b.res(ironOreBuf, ironSmelter, c=>{ c.rate=8; c.label='2 ore'; });
    b.res(copperOreBuf, copperSmelter, c=>{ c.rate=3; c.label='2 ore'; });
    // Activator: a smelter only runs while fuel is present.
    b.st(burner, ironSmelter, c=>{ c.activator=true; c.actOperator='>'; c.actValue=0; c.label='fuel?'; });
    b.st(burner, copperSmelter, c=>{ c.activator=true; c.actOperator='>'; c.actValue=0; c.label='fuel?'; });

    // Belts are capacity-bounded too, so a full plate buffer backs pressure onto
    // the smelter rather than letting the belt hoard an unbounded backlog.
    const ironBelt = b.node(NodeType.DELAY, 600, 580, 'Iron Belt', n=>{ n.delay=3; n.capacity=12; });
    const copperBelt = b.node(NodeType.DELAY, 600, 300, 'Copper Belt', n=>{ n.delay=3; n.capacity=12; });
    b.res(ironSmelter, ironBelt, c=>{ c.rate=4; c.label='plate'; });
    b.res(copperSmelter, copperBelt, c=>{ c.rate=2; c.label='plate'; });

    const ironPlateBuf = b.node(NodeType.POOL, 740, 580, 'Iron Plates', n=>{ n.capacity=28; });
    const copperPlateBuf = b.node(NodeType.POOL, 740, 300, 'Copper Plates', n=>{ n.capacity=24; });
    b.res(ironBelt, ironPlateBuf, c=>{ c.rate=7; });
    b.res(copperBelt, copperPlateBuf, c=>{ c.rate=4; });

    // ===================== TIER 2 — COMPONENT ASSEMBLY =====================
    // Gears (2 iron plate -> 1 gear) and Wire (1 copper plate -> 1 wire).
    const gearPress = b.node(NodeType.CONVERTER, 920, 440, 'Gear Press', n=>{ n.inputAmount=2; n.outputColor=C.gear; n.capacity=8; });
    const wireDrawer = b.node(NodeType.CONVERTER, 920, 300, 'Wire Drawer', n=>{ n.inputAmount=1; n.outputColor=C.wire; n.capacity=8; });
    b.res(ironPlateBuf, gearPress, c=>{ c.rate=4; c.label='2 plate'; });
    b.res(copperPlateBuf, wireDrawer, c=>{ c.rate=3; c.label='plate'; });

    const gearBuf = b.node(NodeType.POOL, 1080, 440, 'Gears', n=>{ n.capacity=22; });
    const wireBuf = b.node(NodeType.POOL, 1080, 300, 'Wire', n=>{ n.capacity=22; });
    b.res(gearPress, gearBuf, c=>{ c.rate=2; });
    b.res(wireDrawer, wireBuf, c=>{ c.rate=3; });

    // Circuit Lab: a multi-ingredient recipe — gears + wire pushed into one
    // converter (inputAmount=3 held resources per circuit).
    const circuitLab = b.node(NodeType.CONVERTER, 1240, 300, 'Circuit Lab', n=>{ n.inputAmount=3; n.outputColor=C.circuit; n.capacity=9; });
    b.res(gearBuf, circuitLab, c=>{ c.rate=2; c.label='gear'; c.labelT=0.6; });
    b.res(wireBuf, circuitLab, c=>{ c.rate=3; c.label='wire'; c.labelT=0.25; });

    // ── Parallel STEEL sub-line (structural frames) ──
    // Iron plates also feed a steel furnace (2 plate -> 1 beam); beams weld into
    // frames. This contends with the gear press for the iron plate buffer — fair
    // allocation splits the plates between the two recipes.
    const steelFurnace = b.node(NodeType.CONVERTER, 920, 580, 'Steel Furnace', n=>{ n.inputAmount=2; n.outputColor=C.steel; n.capacity=8; });
    b.res(ironPlateBuf, steelFurnace, c=>{ c.rate=3; c.label='2 plate'; });
    const steelBuf = b.node(NodeType.POOL, 1080, 580, 'Steel Beams', n=>{ n.capacity=18; });
    b.res(steelFurnace, steelBuf, c=>{ c.rate=2; });
    // Frame Welder is intentionally slow (draws beams at rate 1) so Steel Beams
    // backs up toward its cap — a second, milder back-pressure point.
    const frameWelder = b.node(NodeType.CONVERTER, 1240, 580, 'Frame Welder', n=>{ n.inputAmount=2; n.outputColor=C.frame; n.capacity=8; });
    b.res(steelBuf, frameWelder, c=>{ c.rate=1; c.label='beam'; });

    // Maintenance depot: gears are ALSO consumed (in a small share) to keep the
    // machines running — a competing draw on the gear buffer, drained on demand
    // (PULL, all-or-nothing every few steps).
    const maint = b.node(NodeType.POOL, 1240, 440, 'Spare Parts', n=>{ n.capacity=16; n.flowMode='pull'; n.pullPolicy='all'; });
    b.res(gearBuf, maint, c=>{ c.rate=1; c.interval=3; c.label='upkeep'; });
    const repairs = b.node(NodeType.DRAIN, 1400, 440, 'Repairs');
    b.res(maint, repairs, c=>{ c.rate=1; c.interval=4; c.label='use'; });

    // ===================== TIER 3 — FINAL ASSEMBLY & SHIPPING =====================
    // *** BOTTLENECK: a tiny Circuit buffer (cap 6) drained by a SLOW serial
    // Assembly queue (1 unit / 3 steps). The circuit buffer pins at 6 while the
    // Circuit Lab idles and gears/wire pile up upstream. ***
    const circuitBuf = b.node(NodeType.POOL, 1400, 300, 'Circuits', n=>{ n.capacity=6; n.setCount(0, C.circuit); });
    b.res(circuitLab, circuitBuf, c=>{ c.rate=2; c.label='circuit'; });

    // Capacity 4 on the queue means its intake stalls once it is holding 4
    // units — so the slow service rate (1 / 3 steps) propagates back and pins
    // the Circuits buffer at its cap of 6.
    const assemblyQ = b.node(NodeType.QUEUE, 600, 800, 'Assembly Station', n=>{ n.processTime=3; n.capacity=4; });
    // The line wraps here: Tier 3 sits on the row below, so this feed runs as
    // a conveyor out past Tier 2, back along the gutter and into the station.
    b.res(circuitBuf, assemblyQ, c=>{ c.rate=2; c.label='feed'; c.pathStyle='ortho';
      c.waypoints=[{x:1490,y:300},{x:1490,y:670},{x:510,y:670},{x:510,y:800}]; c.labelT=0.55; });

    // Packer: 1 assembled circuit -> 1 widget.
    const packer = b.node(NodeType.CONVERTER, 760, 800, 'Widget Packer', n=>{ n.inputAmount=1; n.outputColor=C.widget; n.capacity=6; });
    b.res(assemblyQ, packer, c=>{ c.rate=1; });

    const widgetBuf = b.node(NodeType.POOL, 920, 800, 'Widgets', n=>{ n.capacity=40; n.setCount(0, C.widget); });
    b.res(packer, widgetBuf, c=>{ c.rate=1; });

    // Frames buffer (output of the steel sub-line).
    const frameBuf = b.node(NodeType.POOL, 1400, 580, 'Frames', n=>{ n.capacity=24; });
    b.res(frameWelder, frameBuf, c=>{ c.rate=1; });

    // WAREHOUSE — a PULL pool that draws finished widgets + frames on demand
    // (flowMode=pull). It requests up to its incoming rates and takes what is
    // available, decoupling production from dispatch.
    const warehouse = b.node(NodeType.POOL, 1080, 800, 'Warehouse', n=>{ n.capacity=30; n.flowMode='pull'; n.pullPolicy='any'; });
    b.res(widgetBuf, warehouse, c=>{ c.rate=2; c.label='draw'; });
    b.res(frameBuf, warehouse, c=>{ c.rate=2; c.label='draw'; });

    // QC GATE splitter — probabilistic ~90% pass / ~10% scrap, fed from warehouse.
    const qcGate = b.node(NodeType.GATE, 1240, 800, 'QC Sorter', n=>{ n.gateMode='probabilistic'; });
    b.res(warehouse, qcGate, c=>{ c.rate=3; });
    const shipping = b.node(NodeType.DRAIN, 1400, 800, 'Shipping');
    const scrapBin = b.node(NodeType.DRAIN, 1240, 940, 'Scrap Bin');
    b.res(qcGate, shipping, c=>{ c.weight=9; c.label='pass'; });
    b.res(qcGate, scrapBin, c=>{ c.weight=1; c.label='scrap'; });

    // Registers: throughput (shipped tally) and a yield % efficiency metric.
    const throughput = b.node(NodeType.REGISTER, 1400, 940, 'throughput', n=>{ n.formula='shipped'; });
    b.st(shipping, throughput, c=>{ c.variableName='shipped'; c.label='shipped'; });
    b.st(scrapBin, throughput, c=>{ c.variableName='scrapped'; c.label='scrapped'; });
    const yieldPct = b.node(NodeType.REGISTER, 1080, 940, 'yieldPct', n=>{ n.formula='round(100 * shipped / max(1, shipped + scrapped))'; });
    // wipRegister — total work-in-progress held across the component buffers
    // (a one-step-lagged live readout of how clogged the mid-line is).
    const wip = b.node(NodeType.REGISTER, 1240, 160, 'wip', n=>{ n.formula='gearsHeld + wireHeld + circHeld'; });
    b.st(gearBuf, wip, c=>{ c.variableName='gearsHeld'; c.label='gears'; c.labelT=0.1; });
    b.st(wireBuf, wip, c=>{ c.variableName='wireHeld'; c.label='wire'; });
    b.st(circuitBuf, wip, c=>{ c.variableName='circHeld'; c.label='circ'; });

    // ───── Charts + notes ─────
    // Layout: Tiers 0 to 2 read left to right along the top row, and the line
    // wraps down to Tier 3. Notes sit above the short Tier 0/1 groups, the
    // charts left of Tier 3.
    b.note(70, 50, 360, 114,
      'What to watch: Circuits holds only 6, and the slow Assembly Station takes '+
      'one every 3 steps. Circuits pins at its cap, the Circuit Lab idles and Gears '+
      'and Wire fill to 22. Try a bigger Circuits cap or a shorter process time.');
    b.note(450, 50, 360, 114,
      'Mines slowly run down. Smelters only fire while the Burner holds coal. Steel '+
      'Beams back up behind the slow Frame Welder, a milder second jam. The '+
      'Warehouse pulls finished goods, and QC passes about 90%.');
    b.chart(70, 690, 420, 150, 'Back-pressure: Gears and Wire fill, Circuits pins at 6', [gearBuf.id, wireBuf.id, circuitBuf.id, steelBuf.id]);
    b.chart(70, 860, 420, 150, 'Shipped vs scrapped: about 9 in 10 pass QC', [shipping.id, scrapBin.id]);
    this.renderer.render();
  }

  // 9 — BUSINESS CYCLE: a full circular-flow macroeconomy. Household income
  // splits (gate) into consumption / saving / taxes; firms pay wages back —
  // a closed money loop the engine conserves. Banks lend (accelerator),
  // government spends, and a central bank injects countercyclical stimulus
  // through a 6-step policy lag. The lag makes output overshoot, an inflation
  // tax cools it, and "animal spirits" Poisson shocks keep it noisy. Measured
  // (seeds 1-3, 500 steps): GDP keeps swinging about 43-300. With cbCap at
  // 120 the swings faded by step 250 and GDP sat near 122, so the cap is 200.
  _demoBusinessCycle() {
    const b = this._demo();
    b.d.params = {
      mpc: 0.60, savRate: 0.22, taxRate: 0.18,   // marginal propensities (sum ~1)
      wageShare: 0.66,            // labour share of firm revenue
      loanRatio: 0.28,            // base fraction of deposits lent each step
      accel: 1.6,                 // accelerator: extra lending when output is below target
      gTarget: 175,               // central-bank output target (potential GDP)
      govProp: 0.55,              // fraction of the treasury spent each step
      cbGain: 3.0, cbCap: 200,    // monetary stimulus = gain*gap, hard-capped
      inflThresh: 1020, inflCap: 120, inflGain: 0.6,  // inflation tax (overheating leak)
      exportBase: 12, importProp: 0.06,               // foreign sector
    };
    b.d.resourceTypes = [
      { name: 'Cash', color: '#43a047' }, { name: 'Deposits', color: '#1e88e5' },
      { name: 'Credit', color: '#8e24aa' }, { name: 'Tax', color: '#fb8c00' },
      { name: 'Capital', color: '#26a69a' }, { name: 'Bonds', color: '#ec407a' },
    ];

    // ── Groups ──
    b.group(80, 320, 760, 520, 'Real Economy: Circular Flow', '#43a047');
    b.group(80, 880, 760, 360, 'Banking & Credit', '#1e88e5');
    b.group(880, 320, 560, 520, 'Government & Central Bank', '#fb8c00');
    b.group(880, 880, 560, 360, 'Foreign Sector', '#26a69a');

    // ── Registers (dashboard row) ──
    const gdp        = b.node(NodeType.REGISTER, 160, 420, 'gdp',       n => { n.formula = 'cons + inv + gov + nx'; });
    const moneySupply= b.node(NodeType.REGISTER, 360, 420, 'money',     n => { n.formula = 'hh + fm + dep + tre + wf + ln + gm + iv + stm + go + res'; });
    const employment = b.node(NodeType.REGISTER, 560, 420, 'employ',    n => { n.formula = 'min(100, round(gdp / 2.2))'; });
    const confidence = b.node(NodeType.REGISTER, 760, 420, 'confidence', n => { n.formula = 'max(0, min(100, 50 - gap * 0.25))'; });
    const gdpGap     = b.node(NodeType.REGISTER, 1360, 420, 'gap',      n => { n.formula = 'gTarget - gdp'; });
    const inflation  = b.node(NodeType.REGISTER, 1160, 420, 'inflation',n => { n.formula = 'max(0, (money - inflThresh) * inflGain)'; });
    const policyRate = b.node(NodeType.REGISTER, 960, 420, 'rate',     n => { n.formula = 'max(0, 1 + inflation * 0.05 - gap * 0.02)'; });

    // ── HOUSEHOLDS / FIRMS (circular flow) ──
    const households = b.node(NodeType.POOL, 160, 580, 'Households',   n => { n.setCount(240, '#43a047'); n.capacity = 1e7; });
    const incomeSplit= b.node(NodeType.GATE, 360, 580, 'Income Split', n => { n.gateMode = 'deterministic'; });
    const goodsMkt   = b.node(NodeType.POOL, 560, 580, 'Goods Market', n => { n.setCount(0, '#43a047');   n.capacity = 1e7; });
    const production = b.node(NodeType.CONVERTER, 560, 740, 'Production', n => { n.inputAmount = 1; n.outputColor = '#43a047'; });
    const firms      = b.node(NodeType.POOL, 760, 580, 'Firms',        n => { n.setCount(160, '#43a047'); n.capacity = 1e7; });
    const wagePool   = b.node(NodeType.POOL, 360, 740, 'Wage Fund',    n => { n.setCount(0, '#43a047');   n.capacity = 1e7; });
    const capital    = b.node(NodeType.POOL, 760, 740, 'Capital Stock',n => { n.setCount(50, '#26a69a');  n.capacity = 1e7; });
    const cpiDrain   = b.node(NodeType.DRAIN, 160, 740, 'Inflation Tax');

    // ── BANKING ──
    const deposits   = b.node(NodeType.POOL, 160, 1140, 'Deposits',       n => { n.setCount(90, '#1e88e5'); n.capacity = 1e7; });
    const reserves   = b.node(NodeType.POOL, 360, 1140, 'Bank Reserves',  n => { n.setCount(30, '#1e88e5'); n.capacity = 1e7; });
    const loans      = b.node(NodeType.POOL, 360, 980, 'Loans',          n => { n.setCount(0, '#8e24aa');  n.capacity = 1e7; });
    const invLag     = b.node(NodeType.DELAY, 560, 980, 'Investment Lag', n => { n.delay = 3; });
    const investment = b.node(NodeType.POOL, 760, 980, 'Investment',    n => { n.setCount(0, '#8e24aa');  n.capacity = 1e7; });

    // ── GOVERNMENT / CENTRAL BANK ──
    const treasury   = b.node(NodeType.POOL, 1160, 740, 'Treasury',      n => { n.setCount(60, '#fb8c00'); n.capacity = 1e7; });
    const govSpend   = b.node(NodeType.POOL, 960, 740, 'Govt Purchases',n => { n.setCount(0, '#fb8c00');  n.capacity = 1e7; });
    const bonds      = b.node(NodeType.POOL, 1360, 740, 'Bond Market',   n => { n.setCount(0, '#ec407a');  n.capacity = 1e7; });
    const centralBank= b.node(NodeType.SOURCE, 1360, 580, 'Central Bank',n => { n.resourceColor = '#43a047'; });
    const policyLag  = b.node(NodeType.DELAY, 1160, 580, 'Policy Lag',   n => { n.delay = 6; });
    const stimulus   = b.node(NodeType.POOL, 960, 580, 'Stimulus',      n => { n.setCount(0, '#43a047');  n.capacity = 1e7; });

    // ── FOREIGN SECTOR ──
    const rowSrc     = b.node(NodeType.SOURCE, 1160, 980, 'Rest of World', n => { n.resourceColor = '#43a047'; });
    const exportsP   = b.node(NodeType.POOL, 960, 980, 'Exports',  n => { n.setCount(0, '#43a047'); n.capacity = 1e7; });
    const importsD   = b.node(NodeType.DRAIN, 960, 1140, 'Imports');
    const nx         = b.node(NodeType.REGISTER, 1360, 980, 'nx', n => { n.formula = 'exportBase - round(importProp * hh)'; });
    const spirits    = b.node(NodeType.SOURCE, 560, 1140, 'Animal Spirits', n => { n.resourceColor = '#8e24aa'; });

    // ── CIRCULAR FLOW: income -> C/S/T; production -> revenue -> wages -> income ──
    b.res(households, incomeSplit, c => { c.rateMode = RateMode.FORMULA; c.formula = '(mpc + savRate + taxRate) * hh'; c.label = 'income'; });
    b.res(incomeSplit, goodsMkt,  c => { c.weight = 60; c.label = 'consume (C)'; });
    b.res(incomeSplit, deposits,  c => { c.weight = 22; c.label = 'save (S)'; });
    b.res(incomeSplit, treasury,  c => { c.weight = 18; c.label = 'tax (T)';
      c.pathStyle = 'ortho'; c.waypoints = [{ x: 360, y: 660 }, { x: 1160, y: 660 }]; c.labelT = 0.75; });
    b.res(goodsMkt, production,    c => { c.rate = 1e7; c.label = 'demand'; c.cpDx = -40; c.cpDy = 80; });
    b.res(production, firms,       c => { c.rate = 1;   c.label = 'output'; });   // 1:1 conversion (conserves money)
    b.res(firms, wagePool,        c => { c.rateMode = RateMode.FORMULA; c.formula = 'wageShare * fm'; c.label = 'wages'; c.cpDx = 180; });
    b.res(wagePool, households,    c => { c.rate = 1e7; c.label = 'pay'; });

    // ── BANKING: deposits -> loans (accelerator) -> investment lag -> firms; capital builds & depreciates ──
    b.res(deposits, reserves, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.10 * dep'; c.label = 'reserve req'; c.cpDy = 40; });
    b.res(reserves, deposits, c => { c.rate = 4; c.label = 'reflow'; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'gap'; c.condOperator = '<'; c.condValue = 0; });
    b.res(deposits, loans,    c => { c.rateMode = RateMode.FORMULA; c.formula = 'loanRatio * dep + accel * max(0, gap)'; c.label = 'lend'; });
    b.res(loans, invLag,      c => { c.rate = 1e7; c.label = 'fund'; });
    b.res(invLag, investment, c => { c.rate = 1e7; c.label = 'release'; });
    b.res(investment, firms,  c => { c.rateMode = RateMode.FORMULA; c.formula = '0.7 * iv'; c.label = 'invest (I)'; c.cpDx = 80; c.cpDy = 80; });
    b.res(investment, capital,c => { c.rate = 1e7; c.label = 'capex'; });
    b.st(deposits, deposits,  c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 0.02; c.label = 'interest'; });
    b.st(capital, capital,    c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.06; c.label = 'depreciation'; });

    // ── GOVERNMENT: spend purchases; deficit-finance via bonds when gap>0 ──
    b.res(treasury, govSpend, c => { c.rateMode = RateMode.FORMULA; c.formula = 'govProp * tre'; c.label = 'budget'; });
    b.res(govSpend, firms,    c => { c.rate = 1e7; c.label = 'spend (G)'; });
    b.res(reserves, bonds,    c => { c.rateMode = RateMode.FORMULA; c.formula = 'gap > 0 ? round(gap * 0.06) : 0'; c.label = 'bond sale';
      c.pathStyle = 'ortho'; c.waypoints = [{ x: 360, y: 1060 }, { x: 860, y: 1060 }, { x: 860, y: 860 }, { x: 1360, y: 860 }]; c.labelT = 0.6; });
    b.res(bonds, treasury,    c => { c.rate = 1e7; c.label = 'finance'; });

    // ── CENTRAL BANK: countercyclical money creation, capped, through a policy lag (overshoot -> cycle) ──
    b.res(centralBank, policyLag, c => { c.rateMode = RateMode.FORMULA; c.formula = 'min(cbCap, max(0, gap * cbGain))'; c.label = 'QE'; });
    b.res(policyLag, stimulus,    c => { c.rate = 1e7; c.label = 'arrive'; });
    // Runs along the corridor under the indicator row, clear of the circular flow.
    b.res(stimulus, households,   c => { c.rate = 1e7; c.label = 'transfer'; c.pathStyle = 'ortho';
      c.waypoints = [{ x: 960, y: 500 }, { x: 110, y: 500 }, { x: 110, y: 580 }]; c.labelT = 0.3; });
    b.st(gdpGap, centralBank, c => { c.activator = true; c.actOperator = '>'; c.actValue = 0; });   // policy fires only while below target

    // ── ANIMAL SPIRITS: random (Poisson) investment-confidence bursts, likelier in slumps ──
    b.res(spirits, loans, c => { c.rateMode = RateMode.DISTRIBUTION; c.distType = 'poisson'; c.distParam1 = 6; c.label = 'optimism';
      c.chance = 35; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'confidence'; c.condOperator = '<'; c.condValue = 45; });

    // ── INFLATION TAX: drains household cash when the money supply overheats ──
    b.res(households, cpiDrain, c => { c.rateMode = RateMode.FORMULA; c.formula = 'min(inflCap, inflation)'; c.label = 'erosion';
      c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'inflation'; c.condOperator = '>'; c.condValue = 0; });

    // ── FOREIGN SECTOR: exports add demand, imports leak ──
    b.res(rowSrc, exportsP, c => { c.rateMode = RateMode.FORMULA; c.formula = 'max(0, exportBase)'; c.label = 'X'; });
    b.res(exportsP, firms,  c => { c.rate = 1e7; c.label = 'sell abroad'; c.cpDx = -40; });
    b.res(households, importsD, c => { c.rateMode = RateMode.FORMULA; c.formula = 'round(importProp * hh)'; c.label = 'M'; c.cpDx = -180; c.cpDy = 120; });

    // ── STATE PUBLICATIONS (for registers / formula rates) ──
    b.st(households, gdp, c => { c.variableName = 'hh'; });
    b.st(firms, moneySupply, c => { c.variableName = 'fm'; c.cpDy = 40; });
    b.st(deposits, gdp, c => { c.variableName = 'dep'; c.cpDx = 40; c.cpDy = -120; });
    b.st(reserves, moneySupply, c => { c.variableName = 'res'; c.cpDx = 80; });
    b.st(treasury, gdp, c => { c.variableName = 'tre'; c.cpDx = -120; c.cpDy = 120; });
    b.st(wagePool, moneySupply, c => { c.variableName = 'wf'; c.cpDx = 80; c.cpDy = -40; });
    b.st(loans, moneySupply, c => { c.variableName = 'ln'; c.cpDx = 40; c.cpDy = -80; });
    b.st(goodsMkt, gdp, c => { c.variableName = 'cons'; c.cpDy = 40; });
    b.st(goodsMkt, moneySupply, c => { c.variableName = 'gm'; });
    b.st(investment, gdp, c => { c.variableName = 'inv'; c.cpDx = -180; c.cpDy = 40; });
    b.st(investment, moneySupply, c => { c.variableName = 'iv'; c.cpDy = 40; });
    b.st(govSpend, gdp, c => { c.variableName = 'gov'; c.cpDx = -180; });
    b.st(govSpend, moneySupply, c => { c.variableName = 'go'; c.cpDy = 80; });
    b.st(stimulus, moneySupply, c => { c.variableName = 'stm'; c.cpDx = -40; c.cpDy = 40; });
    b.st(nx, gdp, c => { c.variableName = 'nx'; c.cpDx = -80; c.cpDy = 120; });

    // ── NOTES & CHART ──
    // A band above the groups: the notes over the Real Economy they explain,
    // the cycle chart over Government, where the stimulus lives.
    b.note(80, 80, 360, 114,
      'What to watch: GDP booms and busts because QE reaches households 6 steps '+
      'late, so it lands after the economy has already turned. Try cbCap = 120 '+
      'in Params: with less stimulus the swings fade and GDP settles below '+
      'target.');
    b.chart(880, 80, 560, 200, 'GDP swings while late stimulus lands', [gdp.id, stimulus.id]);
    b.note(460, 80, 380, 99,
      'Circular flow: household income splits into consumption, saving and '+
      'taxes. Firms pay wages back to households, a closed loop that conserves '+
      'money exactly.');
    this.renderer.render();
  }

  // 10 — FOOD WEB: a four-trophic ecosystem in one diagram. Seasonal sunlight +
  // recycled nutrients feed two producers (logistic, nutrient-limited); three
  // grazers and a detritivore eat the base; two carnivores hunt them; Hawks are
  // the apex; a decomposer loop returns dead biomass to nutrients. Predation is
  // Lotka-Volterra formula rates; growth/death are register+modifier pairs. With
  // no goal set, the populations cycle against each other. Foxes are deliberately
  // left over-exploiting: they boom, crash the rabbit base, and stay near 1 until
  // a weak return after step ~737 (apex 0.002: rebounds at 103 and 167, then
  // fade). A real dynamic of this coupling rather than a mistuned constant.
  // Measured: even at 3x the birth rate and a quarter of the death rate they
  // still peak (167) and collapse to 1.
  _demoFoodWeb() {
    const b = this._demo();
    b.d.resourceTypes = [
      { name: 'Sunlight', color: '#ffd54f' },
      { name: 'Nutrients', color: '#8d6e63' },
      { name: 'Detritus', color: '#795548' },
      { name: 'Grass', color: '#66bb6a' },
      { name: 'Algae', color: '#26c6da' },
      { name: 'Rabbits', color: '#ffb74d' },
      { name: 'Insects', color: '#9ccc65' },
      { name: 'Zooplankton', color: '#4dd0e1' },
      { name: 'Worms', color: '#a1887f' },
      { name: 'Foxes', color: '#ef5350' },
      { name: 'Birds', color: '#5c6bc0' },
      { name: 'Hawks', color: '#ab47bc' },
    ];

    b.d.params = {
      // producer logistic growth
      grassGrow: 0.28, grassCap: 600,
      algaeGrow: 0.30, algaeCap: 500,
      // grazing coefficients (herbivore eats producer)
      grazeR: 0.0013, grazeI: 0.0013, grazeZ: 0.0018,
      // herbivore assimilation efficiency (grazed biomass -> births)
      effR: 0.50, effI: 0.60, effZ: 0.52,
      // herbivore baseline mortality
      dieR: 0.18, dieI: 0.15, dieZ: 0.20,
      // detritivore (worms eat detritus, eaten by birds)
      grazeW: 0.0015, effW: 0.50, dieW: 0.12,
      huntW: 0.0006,
      // predation (carnivore eats herbivore)
      huntF: 0.0042, huntB: 0.0018,
      effF: 0.58, effB: 0.46,
      dieF: 0.20, dieB: 0.22,
      // apex (hawk eats foxes + birds)
      apex: 0.006, effH: 0.42, dieH: 0.20,
      // seasonal forcing
      season: 0.30, period: 45, rainAmp: 0.25, rainPeriod: 30,
    };

    // ───── groups ─────
    // Energy reads left to right (light and nutrients, producers, grazers,
    // predators); every death drops down a lane onto the bus into Detritus, and
    // Decomposers carry it back up to Nutrients.
    b.group(40, 180, 280, 620, 'Light and nutrients', '#26a69a');
    b.group(360, 180, 220, 740, 'Producers', '#7cb342');
    b.group(600, 40, 240, 880, 'Herbivores', '#9ccc65');
    b.group(860, 40, 440, 880, 'Predators and apex', '#ef5350');
    b.group(360, 960, 940, 200, 'Detritus and worms', '#8d6e63');
    b.group(1340, 960, 320, 200, 'Diagnostics', '#78909c');

    // ───── abiotic layer ─────
    const sun = b.node(NodeType.SOURCE, 100, 420, 'Sunlight', n => { n.resourceColor = '#ffd54f'; });
    // step clock: a pool that gains exactly +1 per step (a 'step'-mode self-modifier),
    // published as `step`, so seasonal forcing reads a clean integer tick count.
    const clock = b.node(NodeType.POOL, 100, 290, 'Clock', n => { n.setCount(0, '#ffd54f'); });
    const season = b.node(NodeType.REGISTER, 260, 290, 'sunFactor',
      n => { n.formula = '1 + season * sin(2 * pi * step / period)'; });
    // a second, faster periodic forcing (rainfall) that modulates algae growth
    const rain = b.node(NodeType.REGISTER, 260, 420, 'rainFactor',
      n => { n.formula = '1 + rainAmp * sin(2 * pi * step / rainPeriod)'; });

    const nutrients = b.node(NodeType.POOL, 260, 550, 'Nutrients',
      n => { n.setCount(400, '#8d6e63'); n.capacity = 1500; });
    const detritus = b.node(NodeType.POOL, 540, 1080, 'Detritus',
      n => { n.setCount(60, '#795548'); n.capacity = 1500; });
    const decomposer = b.node(NodeType.CONVERTER, 260, 720, 'Decomposers',
      n => { n.inputAmount = 2; n.outputColor = '#8d6e63'; });

    // detritivores: worms graze detritus and are preyed on by birds (links the
    // recycling loop to the living web — a "brown food chain").
    const worms = b.node(NodeType.POOL, 700, 1080, 'Worms', n => { n.setCount(40, '#a1887f'); n.capacity = 400; });
    const wormReg = b.node(NodeType.REGISTER, 860, 1080, 'wormBirths',
      n => { n.formula = 'round(effW * grazeW * detritus * worms)'; });

    // ───── producers ─────
    const grass = b.node(NodeType.POOL, 440, 290, 'Grass',
      n => { n.setCount(220, '#66bb6a'); n.capacity = 700; });
    const algae = b.node(NodeType.POOL, 440, 560, 'Algae',
      n => { n.setCount(180, '#26c6da'); n.capacity = 600; });
    // growth gated by both logistic self-limit AND nutrient availability (min term)
    const grassReg = b.node(NodeType.REGISTER, 440, 430, 'grassBirths',
      n => { n.formula = 'round(grassGrow * sunFactor * grass * (1 - grass/grassCap) * min(1, nutrients/200))'; });
    const algaeReg = b.node(NodeType.REGISTER, 440, 700, 'algaeBirths',
      n => { n.formula = 'round(algaeGrow * sunFactor * rainFactor * algae * (1 - algae/algaeCap) * min(1, nutrients/200))'; });

    // ───── herbivores ─────
    const rabbits = b.node(NodeType.POOL, 680, 160, 'Rabbits', n => { n.setCount(50, '#ffb74d'); n.capacity = 400; });
    const insects = b.node(NodeType.POOL, 680, 440, 'Insects', n => { n.setCount(60, '#9ccc65'); n.capacity = 500; });
    const zoopl = b.node(NodeType.POOL, 680, 720, 'Zooplankton', n => { n.setCount(60, '#4dd0e1'); n.capacity = 500; });
    const rabReg = b.node(NodeType.REGISTER, 680, 300, 'rabBirths',
      n => { n.formula = 'round(effR * grazeR * grass * rabbits)'; });
    const insReg = b.node(NodeType.REGISTER, 680, 580, 'insBirths',
      n => { n.formula = 'round(effI * grazeI * grass * insects)'; });
    const zooReg = b.node(NodeType.REGISTER, 680, 860, 'zooBirths',
      n => { n.formula = 'round(effZ * grazeZ * algae * zoopl)'; });

    // ───── carnivores ─────
    const foxes = b.node(NodeType.POOL, 920, 300, 'Foxes', n => { n.setCount(12, '#ef5350'); n.capacity = 200; });
    const birds = b.node(NodeType.POOL, 920, 600, 'Birds', n => { n.setCount(14, '#5c6bc0'); n.capacity = 250; });
    const foxReg = b.node(NodeType.REGISTER, 920, 440, 'foxBirths',
      n => { n.formula = 'round(effF * huntF * rabbits * foxes)'; });
    const birdReg = b.node(NodeType.REGISTER, 920, 740, 'birdBirths',
      n => { n.formula = 'round(effB * (huntB * (insects + zoopl) + huntW * worms) * birds)'; });

    // ───── apex ─────
    const hawk = b.node(NodeType.POOL, 1160, 440, 'Hawks', n => { n.setCount(3, '#ab47bc'); n.capacity = 80; });
    const hawkReg = b.node(NodeType.REGISTER, 1160, 580, 'hawkBirths',
      n => { n.formula = 'round(effH * apex * (foxes + birds) * hawks)'; });

    // weathering input passes through a Delay (slow mineral release from bedrock),
    // a maturation/lag pipeline before reaching the nutrient pool.
    const bedrock = b.node(NodeType.DELAY, 100, 550, 'Bedrock lag', n => { n.delay = 4; });

    // ───── ecosystem diagnostics (read-only registers) ─────
    const totReg = b.node(NodeType.REGISTER, 1400, 1080, 'totalBiomass',
      n => { n.formula = 'grass + algae + rabbits + insects + zoopl + worms + foxes + birds + hawks'; });
    const prodReg = b.node(NodeType.REGISTER, 1500, 1080, 'producerLoad',
      n => { n.formula = 'round(100 * (grass + algae) / (grassCap + algaeCap))'; });
    const predReg = b.node(NodeType.REGISTER, 1600, 1080, 'predatorShare',
      n => { n.formula = 'round(100 * (foxes + birds + hawks) / max(1, grass + algae + rabbits + insects + zoopl + worms + foxes + birds + hawks))'; });

    // ───── step clock ─────
    b.st(clock, clock, c => { c.modifier = true; c.modMode = 'step'; c.modFactor = 1; c.label = 'tick'; });
    b.st(clock, season, c => { c.variableName = 'step'; });

    // ───── PUBLISH state variables (one-step lag) ─────
    b.st(grass, grassReg, c => { c.variableName = 'grass'; });
    b.st(algae, algaeReg, c => { c.variableName = 'algae'; });
    b.st(nutrients, grassReg, c => { c.variableName = 'nutrients'; });
    b.st(detritus, decomposer, c => { c.variableName = 'detritus'; });
    b.st(rabbits, rabReg, c => { c.variableName = 'rabbits'; });
    b.st(insects, insReg, c => { c.variableName = 'insects'; });
    b.st(zoopl, zooReg, c => { c.variableName = 'zoopl'; });
    b.st(foxes, foxReg, c => { c.variableName = 'foxes'; });
    b.st(birds, birdReg, c => { c.variableName = 'birds'; });
    b.st(hawk, hawkReg, c => { c.variableName = 'hawks'; });
    b.st(worms, wormReg, c => { c.variableName = 'worms'; });

    // ───── producer growth (register -> modifier) + nutrient uptake ─────
    b.st(grassReg, grass, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'grow'; });
    b.st(algaeReg, algae, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'grow'; });
    b.st(grassReg, nutrients, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.35; c.label = 'uptake'; });
    b.st(algaeReg, nutrients, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.35; c.label = 'uptake'; });

    // ───── grazing: biomass flows producer -> herbivore (formula predation) ─────
    b.res(grass, rabbits, c => { c.rateMode = RateMode.FORMULA; c.formula = 'grazeR * grass * rabbits'; c.label = 'graze'; });
    b.res(grass, insects, c => { c.rateMode = RateMode.FORMULA; c.formula = 'grazeI * grass * insects'; c.label = 'graze'; });
    b.res(algae, zoopl, c => { c.rateMode = RateMode.FORMULA; c.formula = 'grazeZ * algae * zoopl'; c.label = 'graze'; });

    // ───── herbivore births + mortality ─────
    b.st(rabReg, rabbits, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(insReg, insects, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(zooReg, zoopl, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(rabbits, rabbits, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.18; c.label = 'die'; });
    b.st(insects, insects, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.15; c.label = 'die'; });
    b.st(zoopl, zoopl, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.20; c.label = 'die'; });

    // ───── detritivores: worms graze detritus, are eaten by birds ─────
    b.res(detritus, worms, c => { c.rateMode = RateMode.FORMULA; c.formula = 'grazeW * detritus * worms'; c.label = 'feed'; });
    b.st(wormReg, worms, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(worms, worms, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.12; c.label = 'die'; });

    // ───── predation: herbivore -> carnivore ─────
    b.res(rabbits, foxes, c => { c.rateMode = RateMode.FORMULA; c.formula = 'huntF * rabbits * foxes'; c.label = 'hunt'; });
    b.res(insects, birds, c => { c.rateMode = RateMode.FORMULA; c.formula = 'huntB * insects * birds'; c.label = 'hunt'; });
    b.res(zoopl, birds, c => { c.rateMode = RateMode.FORMULA; c.formula = 'huntB * zoopl * birds'; c.label = 'hunt'; });
    b.res(worms, birds, c => { c.rateMode = RateMode.FORMULA; c.formula = 'huntW * worms * birds'; c.label = 'hunt'; });

    // ───── carnivore births + starvation ─────
    b.st(foxReg, foxes, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(birdReg, birds, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(foxes, foxes, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.20; c.label = 'starve'; });
    b.st(birds, birds, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.22; c.label = 'starve'; });

    // ───── apex predation: carnivore -> hawk ─────
    b.res(foxes, hawk, c => { c.rateMode = RateMode.FORMULA; c.formula = 'apex * foxes * hawks'; c.label = 'prey'; });
    b.res(birds, hawk, c => { c.rateMode = RateMode.FORMULA; c.formula = 'apex * birds * hawks'; c.label = 'prey'; });
    b.st(hawkReg, hawk, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'breed'; });
    b.st(hawk, hawk, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = -0.20; c.label = 'starve'; });

    // ───── DEATH -> detritus (recycling loop) ─────
    b.res(grass, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.06 * grass'; c.label = 'litter'; });
    b.res(algae, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.06 * algae'; c.label = 'litter'; });
    b.res(rabbits, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.08 * rabbits'; c.label = 'carcass'; });
    b.res(insects, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.08 * insects'; c.label = 'carcass'; });
    b.res(zoopl, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.08 * zoopl'; c.label = 'carcass'; });
    b.res(worms, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.07 * worms'; c.label = 'carcass'; });
    b.res(foxes, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.08 * foxes'; c.label = 'carcass'; });
    b.res(birds, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.08 * birds'; c.label = 'carcass'; });
    b.res(hawk, detritus, c => { c.rateMode = RateMode.FORMULA; c.formula = '0.08 * hawks'; c.label = 'carcass'; });

    // detritus -> decomposer -> nutrients (close the loop). The Decomposer
    // consumes 2 detritus per conversion and mineralizes 1 nutrient — a ~50%
    // respiration loss, so the cycle is lossy and self-bounding. Weathering
    // (below) replaces the slow leak.
    b.res(detritus, decomposer, c => { c.rateMode = RateMode.FORMULA; c.formula = 'round(0.35 * detritus)'; c.label = 'decay'; });
    b.res(decomposer, nutrients, c => { c.rate = 1; c.label = 'mineralize'; });
    // sunlight drives a small seasonal weathering input that percolates through a
    // 4-step Bedrock lag (a Delay) before reaching the nutrient pool — replacing
    // the biomass slowly buried/lost from the lossy decomposition cycle.
    b.res(sun, bedrock, c => { c.rateMode = RateMode.FORMULA; c.formula = 'round(4 * sunFactor)'; c.label = 'weather'; });
    b.res(bedrock, nutrients, c => { c.rate = 999; c.label = 'release'; });

    // ───── layout of the wiring ─────
    const conn = (s, t, key) => [...b.d.connections.values()].find(c => c.sourceId === s.id && c.targetId === t.id
      && (key == null || c.label === key || c.variableName === key || (key === 'mod' && c.modifier) || (key === 'res' && c.type === ConnectionType.RESOURCE)));
    const set = (c, o) => Object.assign(c, o);
    // A births register sits under its pool: the published count runs down the
    // left curve, the births modifier back up the right one.
    for (const [pool, reg] of [[grass, grassReg], [algae, algaeReg], [rabbits, rabReg], [insects, insReg], [zoopl, zooReg], [foxes, foxReg], [birds, birdReg], [hawk, hawkReg]]) {
      set(conn(pool, reg), { cpDx: -64 });
      set(conn(reg, pool), { cpDx: 64 });
    }
    // Deaths: a short stub right of the pool (where the pill sits), down a lane,
    // along the bus at y 940 and into the top of Detritus.
    const BUS = 940;
    for (const [n, lane] of [[grass, 540], [algae, 540], [rabbits, 780], [insects, 780], [zoopl, 780], [foxes, 1020], [birds, 1020], [hawk, 1260]]) {
      const c = conn(n, detritus);
      const wps = lane === detritus.x ? [{ x: lane, y: n.y }] : [{ x: lane, y: n.y }, { x: lane, y: BUS }, { x: detritus.x, y: BUS }];
      const stub = lane - n.x - 32;
      const len = stub + Math.abs(BUS - n.y) + Math.abs(lane - detritus.x) + (detritus.y - 32 - BUS);
      set(c, { pathStyle: 'ortho', waypoints: wps, labelT: +(stub / 2 / len).toFixed(3) });
    }
    set(conn(worms, detritus), { cpDy: -36 });
    set(conn(detritus, worms), { cpDy: 36 });
    set(conn(worms, wormReg), { cpDy: 36 });
    set(conn(wormReg, worms), { cpDy: -36 });
    set(conn(detritus, decomposer, 'detritus'), { cpDx: -40, cpDy: -40 });
    set(conn(detritus, decomposer, 'res'), { cpDx: 40, cpDy: 40 });
    set(conn(nutrients, grassReg), { cpDx: 20, cpDy: 30 });
    set(conn(grassReg, nutrients), { cpDx: -20, cpDy: -30 });
    set(conn(algaeReg, nutrients), { labelT: 0.7 });

    // ───── charts ─────
    b.chart(1340, 40, 320, 400, 'Grazers chase the producers', [grass.id, algae.id, rabbits.id, insects.id, zoopl.id]);
    b.chart(1340, 460, 320, 460, 'Predator peaks lag their prey', [foxes.id, birds.id, hawk.id]);
    b.chart(980, 990, 300, 150, 'Nutrients and detritus', [nutrients.id, detritus.id, worms.id]);

    // ───── notes ─────
    b.note(40, 40, 540, 84,
      'What to watch: no goal is set, yet the populations cycle, each predator peaking just ' +
      'after its prey. Foxes boom on plentiful Rabbits, eat their prey base out and crash, ' +
      'then stay scarce for hundreds of steps. Press Run.');
    b.note(40, 820, 280, 100,
      'Every death drops into Detritus, and Decomposers turn it back into Nutrients. ' +
      'Try apex at 0.002 in Params: with Hawks hunting less, the Foxes rebound twice before fading.');
    this.renderer.render();
  }

  // 11 — AUCTION ECONOMY: a player-driven MMO virtual economy. Three gathering
  // chains refine raw goods (ore→bars, wood→planks, herb→potions) through
  // converters, a Forge delay and a Brew queue; a Toolsmith combines bars+planks
  // into tools. Sellers list goods at an auction house (Traders) and players buy
  // them back; scarcity drives price registers that set each trade's gold, and
  // price-elastic demand makes stocks and prices oscillate in a live market.
  _demoAuction() {
    const b = this._demo();
    // ── COLOURS / NAMED RESOURCE TYPES ─────────────────────────────────────────
    const ORE='#90a4ae', BAR='#ffa726', WOOD='#8d6e63', PLANK='#d7a86e',
          HERB='#66bb6a', POTION='#ab47bc', GOLD='#fdd835', TOOL='#26c6da';
    b.d.resourceTypes = [
      { name: 'Ore', color: ORE, icon: 'ore' }, { name: 'Bar', color: BAR, icon: 'crate' },
      { name: 'Wood', color: WOOD, icon: 'log' }, { name: 'Plank', color: PLANK },
      { name: 'Herb', color: HERB, icon: 'leaf' }, { name: 'Potion', color: POTION, icon: 'potion' },
      { name: 'Tool', color: TOOL, icon: 'sword' }, { name: 'Gold', color: GOLD, icon: 'coin' },
    ];
    b.d.params = { baseBar: 5, basePlank: 4, basePotion: 8, baseTool: 10, gquest: 18 };

    // ── GROUPS ──────────────────────────────────────────────────────────────────
    // One row per good, read left to right: gather, refine, stock, then the
    // auction house (price, sale, vault) and the players who buy it back.
    // Sellers' gold drops down a lane into the Guild Bank at the bottom left.
    b.group(40, 140, 760, 780, 'Gathering and refining', '#8d6e63');
    b.group(820, 40, 500, 880, 'Auction house', '#f06292');
    b.group(1340, 40, 280, 1220, 'Players', '#fdd835');
    b.group(400, 960, 400, 160, 'Guild treasury', '#90a4ae');

    // ── GATHERING: SOURCE -> (yield GATE) -> RAW POOL -> REFINING CONVERTER ──────
    const oreMine = b.node(NodeType.SOURCE, 100, 200, 'Ore Mine', n => { n.resourceColor = ORE; });
    // Mining yield: a probabilistic gate routes most ore to the pool, the rest is
    // worthless slag (waste) — weighted routing that also adds noise to supply.
    const oreGate = b.node(NodeType.GATE, 220, 200, 'Ore Vein', n => { n.gateMode = 'probabilistic'; });
    const slag = b.node(NodeType.DRAIN, 220, 400, 'Slag');
    const orePool = b.node(NodeType.POOL, 360, 200, 'Ore', n => { n.capacity = 30; n.setCount(10, ORE); });
    const smelter = b.node(NodeType.CONVERTER, 600, 200, 'Smelter', n => { n.inputAmount = 2; n.outputColor = BAR; n.capacity = 8; });

    const forest = b.node(NodeType.SOURCE, 100, 600, 'Forest', n => { n.resourceColor = WOOD; });
    const woodPool = b.node(NodeType.POOL, 360, 600, 'Wood', n => { n.capacity = 30; n.setCount(10, WOOD); });
    const sawmill = b.node(NodeType.CONVERTER, 600, 600, 'Sawmill', n => { n.inputAmount = 2; n.outputColor = PLANK; n.capacity = 8; });

    const garden = b.node(NodeType.SOURCE, 100, 800, 'Herb Garden', n => { n.resourceColor = HERB; });
    const herbPool = b.node(NodeType.POOL, 360, 800, 'Herbs', n => { n.capacity = 30; n.setCount(12, HERB); });
    const alchemy = b.node(NodeType.CONVERTER, 600, 800, 'Alchemy Lab', n => { n.inputAmount = 3; n.outputColor = POTION; n.capacity = 6; });

    // gather rates: dice + Poisson for lively, slightly noisy raw supply
    b.res(oreMine, oreGate, c => { c.rateMode = RateMode.DICE; c.dice = '1d4'; c.label = '1d4'; });
    b.res(oreGate, orePool, c => { c.weight = 4; });   // ~80% usable ore
    b.res(oreGate, slag, c => { c.weight = 1; });     // ~20% waste
    b.res(forest, woodPool, c => { c.rateMode = RateMode.DICE; c.dice = '1d4'; c.label = '1d4'; });
    b.res(garden, herbPool, c => { c.rateMode = RateMode.DISTRIBUTION; c.distType = 'poisson'; c.distParam1 = 5; c.label = 'Poisson'; });

    // raw -> converter (PUSH). The feed is GATED on the finished-good stock: when
    // the market is glutted (stock above a ceiling) refining halts at the converter
    // input — just-in-time production that bounds every stock pool. (Conditions are
    // honoured on resource connections, but NOT on a delay/queue's own outputs, so
    // we throttle here, upstream of the Forge delay and Brew queue.)
    b.res(orePool, smelter, c => { c.rate = 2; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'bar_stock'; c.condOperator = '<'; c.condValue = 22; });
    b.res(woodPool, sawmill, c => { c.rate = 2; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'plank_stock'; c.condOperator = '<'; c.condValue = 22; });
    b.res(herbPool, alchemy, c => { c.rate = 3; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'potion_stock'; c.condOperator = '<'; c.condValue = 18; });

    // ── CRAFTING LATENCY: a Forge delay and a Brew queue before stock ───────────
    const forge = b.node(NodeType.DELAY, 740, 200, 'Forge', n => { n.delay = 3; });
    // Brew queue is a single-server FIFO (1 potion / 2 steps). Cap it so excess
    // potions back up into the Alchemy Lab -> Herbs instead of growing forever.
    const brewQ = b.node(NodeType.QUEUE, 740, 800, 'Brew Queue', n => { n.processTime = 2; n.capacity = 6; });

    // ── CRAFTED-GOOD STOCK POOLS — auction supply; also hold sellers' gold ───────
    const barStock = b.node(NodeType.POOL, 880, 200, 'Bar Stock', n => { n.capacity = 400; n.setCount(14, BAR); });
    const plankStock = b.node(NodeType.POOL, 880, 600, 'Plank Stock', n => { n.capacity = 400; n.setCount(14, PLANK); });
    const potionStock = b.node(NodeType.POOL, 880, 800, 'Potion Stock', n => { n.capacity = 400; n.setCount(10, POTION); });

    // Smelter -> Forge(delay) -> Bar Stock. Rates match release so the delay only
    // adds latency (~3 units in flight) and never builds a runaway backlog.
    b.res(smelter, forge, c => { c.rate = 1; });
    b.res(forge, barStock, c => { c.rate = 2; });
    // Sawmill -> Plank Stock direct
    b.res(sawmill, plankStock, c => { c.rate = 1; });
    // Alchemy -> Brew Queue -> Potion Stock ; the single-server queue serialises
    // potion output to 1 per processTime and is capacity-capped so excess backs up.
    b.res(alchemy, brewQ, c => { c.rate = 1; });
    b.res(brewQ, potionStock, c => { c.rate = 1; });

    // ── TIER-2 CRAFT: Bars + Planks -> Tools (a Toolsmith converter) ────────────
    // The Toolsmith only buys raw goods when there's a SURPLUS (stock above a
    // floor), so it can't starve the auction supply — it competes for goods.
    const toolsmith = b.node(NodeType.CONVERTER, 600, 400, 'Toolsmith', n => { n.inputAmount = 2; n.outputColor = TOOL; n.capacity = 6; });
    const toolStock = b.node(NodeType.POOL, 880, 400, 'Tool Stock', n => { n.capacity = 200; n.setCount(8, TOOL); });
    b.res(barStock, toolsmith, c => { c.rate = 1; c.colorFilter = BAR; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'bar_stock'; c.condOperator = '>'; c.condValue = 12; });
    b.res(plankStock, toolsmith, c => { c.rate = 1; c.colorFilter = PLANK; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'plank_stock'; c.condOperator = '>'; c.condValue = 12; });
    b.res(toolsmith, toolStock, c => { c.rate = 1; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'tool_stock'; c.condOperator = '<'; c.condValue = 22; });

    // ── PRICE REGISTERS: scarcity raises price (supply -> price feedback) ────────
    const barPrice = b.node(NodeType.REGISTER, 1120, 130, 'bar_price',
      n => { n.formula = 'round(baseBar * (1 + max(0, 30 - bar_stock)/12))'; });
    const plankPrice = b.node(NodeType.REGISTER, 1120, 530, 'plank_price',
      n => { n.formula = 'round(basePlank * (1 + max(0, 30 - plank_stock)/12))'; });
    const potionPrice = b.node(NodeType.REGISTER, 1120, 730, 'potion_price',
      n => { n.formula = 'round(basePotion * (1 + max(0, 24 - potion_stock)/10))'; });
    const toolPrice = b.node(NodeType.REGISTER, 1120, 330, 'tool_price',
      n => { n.formula = 'round(baseTool * (1 + max(0, 20 - tool_stock)/8))'; });

    // publish stock counts as variables (one-step lag) for the price registers
    b.st(barStock, barPrice, c => { c.variableName = 'bar_stock'; c.label = 'stock'; });
    b.st(plankStock, plankPrice, c => { c.variableName = 'plank_stock'; c.label = 'stock'; });
    b.st(potionStock, potionPrice, c => { c.variableName = 'potion_stock'; c.label = 'stock'; });
    b.st(toolStock, toolPrice, c => { c.variableName = 'tool_stock'; c.label = 'stock'; });

    // ── AUCTION HOUSE (SELL SIDE): stock pays goods, AH Vault pays gold back ──────
    // stock -> T -> ahGold : A=stock pays goods, B=ahGold pays gold back to stock.
    const ahGold = b.node(NodeType.POOL, 1280, 500, 'AH Vault', n => { n.capacity = 100000; n.setCount(1200, GOLD); });
    const barAuction = b.node(NodeType.TRADER, 1120, 230, 'Bar Sale');
    const plankAuction = b.node(NodeType.TRADER, 1120, 630, 'Plank Sale');
    const potionAuction = b.node(NodeType.TRADER, 1120, 830, 'Potion Sale');
    const toolAuction = b.node(NodeType.TRADER, 1120, 430, 'Tool Sale');

    // Sellers only LIST goods while stock is above a floor (they hold a reserve),
    // so a sell-off can't crash stock to zero — it relaxes, supply rebuilds.
    b.res(barStock, barAuction, c => { c.rate = 2; c.colorFilter = BAR; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'bar_stock'; c.condOperator = '>'; c.condValue = 6; });
    b.res(barAuction, ahGold, c => { c.rateMode = RateMode.FORMULA; c.formula = '2 * bar_price'; c.colorFilter = GOLD; c.label = 'gold'; });
    b.res(plankStock, plankAuction, c => { c.rate = 2; c.colorFilter = PLANK; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'plank_stock'; c.condOperator = '>'; c.condValue = 6; });
    b.res(plankAuction, ahGold, c => { c.rateMode = RateMode.FORMULA; c.formula = '2 * plank_price'; c.colorFilter = GOLD; c.label = 'gold'; });
    b.res(potionStock, potionAuction, c => { c.rate = 1; c.colorFilter = POTION; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'potion_stock'; c.condOperator = '>'; c.condValue = 4; });
    b.res(potionAuction, ahGold, c => { c.rateMode = RateMode.FORMULA; c.formula = 'potion_price'; c.colorFilter = GOLD; c.label = 'gold'; });
    b.res(toolStock, toolAuction, c => { c.rate = 1; c.colorFilter = TOOL; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'tool_stock'; c.condOperator = '>'; c.condValue = 4; });
    b.res(toolAuction, ahGold, c => { c.rateMode = RateMode.FORMULA; c.formula = 'tool_price'; c.colorFilter = GOLD; c.label = 'gold'; });

    // ── GUILD BANK: pulls sellers' earned gold OUT of stock pools (keeps room) ───
    const guildVault = b.node(NodeType.POOL, 520, 1040, 'Guild Bank', n => { n.capacity = 100000; n.setCount(0, GOLD); n.flowMode = 'pull'; n.pullPolicy = 'any'; });
    b.res(barStock, guildVault, c => { c.rate = 999; c.colorFilter = GOLD; c.label = 'profit'; });
    b.res(plankStock, guildVault, c => { c.rate = 999; c.colorFilter = GOLD; c.label = 'profit'; });
    b.res(potionStock, guildVault, c => { c.rate = 999; c.colorFilter = GOLD; c.label = 'profit'; });
    b.res(toolStock, guildVault, c => { c.rate = 999; c.colorFilter = GOLD; c.label = 'profit'; });

    // ── PLAYERS (BUY SIDE): players pay gold to AH Vault, take goods home ─────────
    // ahGold -> T -> playerGold : AH pays goods, players pay gold back to AH Vault.
    // This RECYCLES gold into the AH Vault so the sell side never runs dry.
    const playerGold = b.node(NodeType.POOL, 1520, 1040, 'Player Purse', n => { n.capacity = 100000; n.setCount(600, GOLD); });
    const buyBars = b.node(NodeType.TRADER, 1520, 200, 'Buy Bars');
    const buyTools = b.node(NodeType.TRADER, 1520, 400, 'Buy Tools');
    const buyPlanks = b.node(NodeType.TRADER, 1520, 600, 'Buy Planks');
    const buyPotions = b.node(NodeType.TRADER, 1520, 800, 'Buy Potions');
    // AH pays goods (filtered), players pay gold (price + AH markup) back to AH.
    // Buy-back gold per unit > sell payout per unit, so the AH Vault is never
    // drained (the house takes a small cut on every round trip). DEMAND IS PRICE-
    // ELASTIC: players only buy while the price sits below a threshold, so a
    // scarcity spike (high price) cools demand and lets stock recover — the swing
    // that makes prices and stocks oscillate instead of flat-lining.
    b.res(ahGold, buyBars, c => { c.rate = 2; c.colorFilter = BAR; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'bar_price'; c.condOperator = '<'; c.condValue = 13; });
    b.res(buyBars, playerGold, c => { c.rateMode = RateMode.FORMULA; c.formula = '2 * (bar_price + 3)'; c.colorFilter = GOLD; c.label = 'gold'; });
    b.res(ahGold, buyTools, c => { c.rate = 1; c.colorFilter = TOOL; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'tool_price'; c.condOperator = '<'; c.condValue = 16; });
    b.res(buyTools, playerGold, c => { c.rateMode = RateMode.FORMULA; c.formula = 'tool_price + 4'; c.colorFilter = GOLD; c.label = 'gold'; });
    b.res(ahGold, buyPlanks, c => { c.rate = 2; c.colorFilter = PLANK; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'plank_price'; c.condOperator = '<'; c.condValue = 11; });
    b.res(buyPlanks, playerGold, c => { c.rateMode = RateMode.FORMULA; c.formula = '2 * (plank_price + 2)'; c.colorFilter = GOLD; c.label = 'gold'; });
    b.res(ahGold, buyPotions, c => { c.rate = 1; c.colorFilter = POTION; c.condEnabled = true; c.condRefMode = 'variable'; c.condVariable = 'potion_price'; c.condOperator = '<'; c.condValue = 20; });
    b.res(buyPotions, playerGold, c => { c.rateMode = RateMode.FORMULA; c.formula = 'potion_price + 3'; c.colorFilter = GOLD; c.label = 'gold'; });

    // Goods bought are consumed by the player base (a drain on the Player Purse's
    // goods so demand persists and the AH supply keeps cycling).
    const playerUse = b.node(NodeType.DRAIN, 1380, 1040, 'Goods Used');
    b.res(playerGold, playerUse, c => { c.rate = 99; c.colorFilter = BAR; c.label = 'use'; });
    b.res(playerGold, playerUse, c => { c.rate = 99; c.colorFilter = PLANK; c.label = 'use'; });
    b.res(playerGold, playerUse, c => { c.rate = 99; c.colorFilter = TOOL; c.label = 'use'; });
    b.res(playerGold, playerUse, c => { c.rate = 99; c.colorFilter = POTION; c.label = 'use'; });

    // ── GOLD FAUCET (quests) -> Player Purse, and SINK (tax) on Guild Bank ───────
    const questBoard = b.node(NodeType.SOURCE, 1520, 1200, 'Quest Board', n => { n.resourceColor = GOLD; });
    b.res(questBoard, playerGold, c => { c.rateMode = RateMode.FORMULA; c.formula = 'gquest'; c.colorFilter = GOLD; c.label = 'rewards'; });

    const taxSink = b.node(NodeType.DRAIN, 700, 1040, 'Tax & Repairs');
    b.res(guildVault, taxSink, c => { c.rateMode = RateMode.FORMULA; c.formula = 'round(guild_gold * 0.04)'; c.colorFilter = GOLD; c.label = '4% tax'; });
    b.st(guildVault, taxSink, c => { c.variableName = 'guild_gold'; c.label = 'gold'; });

    // ── GOLD-DRIVEN PROSPECTING: a flush guild funds bonus ore (register+modifier)
    const prospect = b.node(NodeType.REGISTER, 360, 400, 'prospect',
      n => { n.formula = 'guild_gold > 300 ? 2 : 0'; });
    b.st(prospect, orePool, c => { c.modifier = true; c.modMode = 'rate'; c.modFactor = 1; c.label = 'bonus ore'; });

    // ── WIRING LAYOUT ───────────────────────────────────────────────────────────
    const conn = (s, t, key) => [...b.d.connections.values()].find(c => c.sourceId === s.id && c.targetId === t.id
      && (key == null || c.colorFilter === key || c.variableName === key || (key === 'res' && c.type === ConnectionType.RESOURCE)));
    // Ortho route whose pill sits `at` px along the path.
    const route = (c, s, t, wps, at) => {
      const pts = [s, ...wps, t]; let len = -64;
      for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
      Object.assign(c, { pathStyle: 'ortho', waypoints: wps, labelT: +(at / len).toFixed(3) });
    };
    // Sellers' gold: down a lane right of the stocks, along y 940, into the Guild Bank.
    for (const st of [barStock, toolStock, plankStock, potionStock])
      route(conn(st, guildVault), st, guildVault, [{ x: 920, y: st.y }, { x: 920, y: 940 }, { x: guildVault.x, y: 940 }], 8 + 100);
    // Players' gold: down a lane right of the buyers into the Player Purse.
    for (const t of [buyBars, buyTools, buyPlanks, buyPotions])
      route(conn(t, playerGold), t, playerGold, [{ x: 1580, y: t.y }, { x: 1580, y: playerGold.y }], 28 + 100);
    // The four kinds of goods used up: one curve each, pills stacked.
    [BAR, PLANK, TOOL, POTION].forEach((col, i) => { conn(playerGold, playerUse, col).cpDy = -75 + 50 * i; });
    conn(ahGold, buyBars).labelT = 0.4;
    conn(guildVault, taxSink, 'res').cpDy = 36;
    conn(guildVault, taxSink, 'guild_gold').cpDy = -36;

    // ── CHARTS + NOTES ──────────────────────────────────────────────────────────
    b.chart(820, 960, 240, 300, 'Stocks rise and fall', [barStock.id, plankStock.id, potionStock.id, toolStock.id]);
    b.chart(1080, 960, 240, 300, 'Prices jump when stock runs low', [barPrice.id, plankPrice.id, potionPrice.id, toolPrice.id]);

    b.note(40, 40, 760, 70,
      'What to watch: stocks and prices swing against each other. When a stock runs low its price ' +
      'jumps, buyers hold off until it refills, then the price drops and they buy again. Press Run ' +
      'and watch the two charts.');
    b.note(40, 960, 340, 100,
      'Gold loops: quests → players → auction house → sellers → Guild Bank → tax. ' +
      'Try gquest at 40 in Params: gold piles up in the Player Purse, because price, not cash, ' +
      'limits what players buy.');
    this.renderer.render();
  }

  // ── PROBABILITY AND GAME THEORY ─────────────────────────────────────────────
  // Small register models from docs/RECIPES.md, each with a saved check that
  // pins the exact answer (a unit test runs every check through the CLI).
  // A register's label is its variable name, so they read each other directly.
  _reg(b, x, y, name, formula, f) {
    return b.node(NodeType.REGISTER, x, y, name, n => { n.formula = formula; if (f) f(n); });
  }

  _demoDicePool() {
    const b = this._demo();
    b.d.params = { dice: 5, sides: 6, hits: 2 };
    b.group(260, 180, 460, 200, 'Dice Pool: 5d6, a 1 or 2 succeeds', '#ffb74d');
    const k = this._reg(b, 380, 290, 'successes', 'binomial(dice, hits / sides)');
    this._reg(b, 600, 290, 'twoPlus', 'successes >= 2 ? 1 : 0');
    b.chart(260, 420, 460, 170, 'Successes, rerolled every step', [k.id]).chartType = 'step';
    b.d.assertions = ['on average: successes >= 2 = 0.5390947'];
    b.note(760, 180, 280, 0,
      'Each step rolls the pool again: successes counts the dice that came up 1 or 2.\n\n' +
      'Open Analysis, then Monte Carlo, and run a batch. The distribution column is the ' +
      'pool\'s histogram, and the mean of twoPlus is the chance of 2 or more successes ' +
      '(exactly 53.9%). Change dice, sides or hits in Params to try another pool.');
    this.renderer.render();
  }

  _demoPity() {
    const b = this._demo();
    b.d.params = { chance: 0.02, hard: 50 };
    b.group(260, 180, 460, 200, 'Pity Timer: 2% drop, guaranteed by pull 50', '#ab47bc');
    this._reg(b, 380, 290, 'pulls', 'step');
    this._reg(b, 600, 290, 'drop', 'step >= 1 and (step >= hard or random() < chance) ? 1 : 0',
      n => { n.endEnabled = true; n.endOperator = '>='; n.endValue = 1; });
    b.d.assertions = ['on average: step = 31.79152'];
    b.note(760, 180, 280, 0,
      'One pull per step. The run stops on the first drop, so pulls at the end is how long ' +
      'that player waited.\n\nRun a batch: the mean of pulls is the expected wait, ' +
      '(1 - 0.98^50) / 0.02 = 31.8, and p90 shows the unlucky tail the pity cap cuts off. ' +
      'Raise hard in Params and watch the tail grow.');
    this.renderer.render();
  }

  _demoMarkov() {
    const b = this._demo();
    b.group(260, 180, 460, 200, 'Markov Chain: three states, one absorbing', '#26c6da');
    const s = this._reg(b, 380, 290, 'state',
      'step < 1 ? 1 : pickRandom([1, 2, 3], [[0.5, 0.4, 0.1], [0.2, 0.5, 0.3], [0, 0, 1]][prev(state, 1), :])');
    this._reg(b, 600, 290, 'absorbed', 'state == 3 ? 1 : 0',
      n => { n.endEnabled = true; n.endOperator = '>='; n.endValue = 1; });
    b.chart(260, 420, 460, 170, 'State over time, until it reaches 3', [s.id]).chartType = 'step';
    b.d.assertions = ['on average: step = 5.294118'];
    b.note(760, 180, 280, 0,
      'Each row of the matrix in state\'s formula is one state\'s odds of moving to 1, 2 ' +
      'or 3. State 3 never leaves, so the run ends there.\n\nRun a batch: the average end ' +
      'step is the expected time to absorption (5.29). Think of it as a player drifting ' +
      'between engaged, lapsing and churned.');
    this.renderer.render();
  }

  _demoHawkDove() {
    const b = this._demo();
    b.d.params = { V: 2, C: 4 };
    b.group(260, 180, 680, 200, 'Hawk and Dove: prize V, fight cost C', '#ef5350');
    this._reg(b, 380, 290, 'fHawk', 'prev(hawks, 0.1) * (V - C) / 2 + (1 - prev(hawks, 0.1)) * V');
    this._reg(b, 600, 290, 'fDove', '(1 - prev(hawks, 0.1)) * V / 2');
    const h = this._reg(b, 820, 290, 'hawks',
      'step < 1 ? 0.1 : prev(hawks, 0.1) + 0.1 * prev(hawks, 0.1) * (1 - prev(hawks, 0.1)) * (fHawk - fDove)');
    b.chart(260, 420, 680, 170, 'Share of hawks: settles at V / C', [h.id]);
    b.d.assertions = ['at end: abs(hawks - V / C) < 0.01'];
    b.note(980, 180, 260, 0,
      'Hawks always fight, doves share. A strategy\'s share grows with how much better ' +
      'than average it scores against the current mix (replicator dynamics).\n\nHawks ' +
      'settle at V / C, here half. Make fights costlier (raise C) and the population ' +
      'turns peaceful. No randomness: one run is the answer.');
    this.renderer.render();
  }

  _demoMeta() {
    const b = this._demo();
    b.d.params = { dt: 0.5 };
    b.group(260, 150, 900, 320, 'Matchup Meta: four factions, one win chance table', '#66bb6a');
    const rows = {
      Arch: [0.5, 0.6, 0.35, 0.55], Cav: [0.4, 0.5, 0.65, 0.6],
      Pike: [0.65, 0.35, 0.5, 0.5], Knight: [0.45, 0.4, 0.5, 0.45],
    };
    const mix = '[prev(Arch, 0.25), prev(Cav, 0.25), prev(Pike, 0.25), prev(Knight, 0.25)]';
    const shares = [];
    Object.entries(rows).forEach(([f, row], i) => {
      const x = 380 + i * 160;
      this._reg(b, x, 250, 'f' + f, `multiply([${row.join(', ')}], ${mix})`);
      shares.push(this._reg(b, x, 380, f, `step < 1 ? 0.25 : prev(${f}, 0.25) * (1 + dt * (f${f} - avg))`));
    });
    this._reg(b, 1040, 315, 'avg',
      'prev(Arch, 0.25) * fArch + prev(Cav, 0.25) * fCav + prev(Pike, 0.25) * fPike + prev(Knight, 0.25) * fKnight');
    b.chart(260, 510, 900, 190, 'Faction shares of the field', shares.map(n => n.id));
    b.d.assertions = ['at end: Knight < 0.01'];
    b.note(1200, 150, 270, 0,
      'Top row: each faction\'s win chance against the current field (its row of the ' +
      'matchup table times everyone\'s share). Bottom row: shares grow by how far that ' +
      'beats the average.\n\nKnight wins under half its games against every mix, so it ' +
      'drops out of the meta. Edit a row in fKnight to buff it and see if it survives.');
    this.renderer.render();
  }
}

App._mixin(AppDemos);
