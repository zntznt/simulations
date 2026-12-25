// Runs Monte Carlo batches on Web Workers, one slice of trial indices per worker,
// so a batch uses every core and never blocks the page. Trials are independent
// (each has its own sub-seed and random stream), so merging the slices in trial
// order gives exactly the in-page result.
// Browser only, and optional: SimEngine.runMonteCarloAsync uses it when it is
// installed, and anything that stops a worker (file://, a load error) falls
// back to the in-page path for that batch.
//
// Workers run the code of this page, taken right after it started. A worker that loaded
// the files when it starts would get what the site has by then: after an update, added
// runs came from another engine than the ones they joined, and a replay could not
// match. So a result never needs a note of which engine made it: it is the page's.

// What a worker does: trials [from, to) of a batch, posting back each one's outcome. It is
// sent as text after math.js, model.js and engine.js, and sees only what is in those. Kept
// here and not in a file of its own, which nothing would refresh in a browser's cache.
function mcWorker({ data: { job, from, to } }) {
  try {
    const eng = new SimEngine(new Diagram());
    const trials = [];
    for (let r = from; r < to; r++) {
      const it = eng._mcTrial(job, r);
      let x = it.next();
      while (!x.done) x = it.next();
      trials.push(x.value);
      postMessage({ done: trials.length });
    }
    postMessage({ trials });
  } catch (e) {
    postMessage({ error: String((e && e.message) || e) });
  }
}

// Is this text what the page runs? Compares every class and function, word for word.
// shortcut: top level constants are not compared, add them if one ever slips by. math.js has a hash.
function mcOwnCode(text) {
  return [...text.matchAll(/^(?:class|function\*?) (\w+)/gm)].every(([, name]) => text.includes(String((0, eval)(name))));
}

SimEngine.mcPool = {
  // Resolves to the workers' script, or to null when there is none to trust. Read once the
  // page's own scripts have run, so it does not hold them up, from what was cached for them
  // just then, also when that is stale by now. The hash of math.js is in index.html, which loads
  // before it: when what comes last is still what the page asked for first, so was the script between.
  url: location.protocol === 'file:' ? null
    : new Promise(ready => addEventListener('DOMContentLoaded', () => setTimeout(ready), { once: true }))
      .then(() => Promise.all(['vendor/math.min.js', 'js/model.js', 'js/engine.js']
        .map(f => fetch(f, { cache: 'force-cache', integrity: document.querySelector(`script[src="${f}"]`).dataset.hash }).then(r => (r.ok ? r.text() : Promise.reject(new Error(f)))))))
      .then(([math, model, engine]) => (mcOwnCode(model) && mcOwnCode(engine)
        ? URL.createObjectURL(new Blob([[math, model, engine, `onmessage = ${mcWorker};`].join('\n')], { type: 'text/javascript' })) : null))
      .catch(() => null),
  // ponytail: a fresh set of workers per batch; keep them alive between
  // batches if sweep start-up time ever shows up.
  size: Math.max(1, Math.min(8, navigator.hardwareConcurrency || 2)),
  // Starting the workers costs ~300 ms (each parses math.js), so a batch only
  // goes off-thread when it would take longer than that in-page. The unit is
  // runs × steps × (nodes + connections); ~100k measured at ~0.5 s on the F2P
  // template. ponytail: a rough estimate, formula-heavy models run slower.
  minWork: 100000,

  run(engine, runs, maxSteps, opts = {}) {
    const job = engine._mcSetup(runs, maxSteps, opts);
    const size = (job.base.nodes || []).length + (job.base.connections || []).length;
    const prior = engine._mcPrior(job, opts), left = job.runs - prior.length;
    if (!left || left * job.maxSteps * size < this.minWork) return engine._mcAsyncLocal(runs, maxSteps, opts);
    const n = Math.min(this.size, left);
    const workers = [];
    const slices = new Array(n).fill(null);
    const done = new Array(n).fill(0);
    return new Promise(resolve => {
      let settled = false, poll = null;
      const settle = v => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        for (const w of workers) w.terminate();
        resolve(typeof v === 'function' ? v() : v);
      };
      const fallback = () => settle(() => engine._mcAsyncLocal(runs, maxSteps, opts));
      poll = setInterval(() => { if (opts.shouldCancel && opts.shouldCancel()) settle(null); }, 50);
      Promise.resolve(this.url).then(url => {
        if (settled) return;
        if (!url) { fallback(); return; }
        for (let i = 0; i < n; i++) {
          const w = new Worker(url);
          workers.push(w);
          w.onerror = e => { e.preventDefault(); fallback(); };
          w.onmessage = ({ data }) => {
            if (data.error) { fallback(); return; }
            if (data.trials) {
              slices[i] = data.trials;
              if (slices.every(Boolean)) settle(engine._mcSummary(job, prior.concat(slices.flat())));
              return;
            }
            done[i] = data.done;
            if (opts.onProgress) opts.onProgress(done.reduce((a, b) => a + b, prior.length), job.runs);
          };
          w.postMessage({ job, from: prior.length + Math.floor(i * left / n), to: prior.length + Math.floor((i + 1) * left / n) });
        }
      }).catch(fallback);
    });
  },
};
