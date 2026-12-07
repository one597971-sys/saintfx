const assert = require('assert');
const E = require('../public/analysis/engine.js');
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const seq = (n, seed, gen) => { const r = rng(seed), a = []; for (let i = 0; i < n; i++) a.push(gen(r, a)); return a; };
const uni = r => Math.floor(r() * 10);

// 1) Random digits must (almost) never produce an "edge".
let fp = 0, N = 0;
for (const n of [500, 1000, 2000, 5000]) for (let s = 1; s <= 100; s++) { N++; if (E.analyze(seq(n, s * 31 + n, uni), {}).edgeDetected) fp++; }
assert.ok(fp / N <= 0.01, 'false positive rate too high: ' + fp / N);

// 2) Real structure must be found with enough data.
const even56 = r => { const ev = r() < 0.56, d = Math.floor(r() * 5) * 2; return ev ? d : d + 1; };
const markov = (r, a) => (a[a.length - 1] === 7 && r() < 0.35) ? 3 : Math.floor(r() * 10);
for (const [name, g] of [['even56', even56], ['markov', markov]]) {
    let det = 0; for (let s = 1; s <= 30; s++) if (E.analyze(seq(3000, s + 7, g), {}).edgeDetected) det++;
    assert.ok(det >= 28, name + ' detected only ' + det + '/30');
}

// 3) Too little data -> never an edge; probabilities are a proper distribution.
assert.strictEqual(E.analyze(seq(300, 1, even56), {}).edgeDetected, false);
const a = E.analyze(seq(1000, 5, uni), { barrier: 4 });
assert.ok(Math.abs(a.walk.next.reduce((x, y) => x + y) - 1) < 1e-9);
assert.strictEqual(a.signal, null);
const ev = a.candidates.find(c => c.id === 'Even');
assert.ok(Math.abs(ev.breakeven - 0.5 / 0.975) < 1e-12);
// 4) p-values behave
assert.ok(Math.abs(E.chiSquareP(16.919, 9) - 0.05) < 1e-3);
console.log('signal engine tests passed (false positives ' + fp + '/' + N + ')');
