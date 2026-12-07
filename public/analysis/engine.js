/* Pure analysis engine: no DOM, no network. Works in browsers and Node. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AnalysisEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Last digit of a price using the symbol's pip size (e.g. 1234.50, pip 2 -> 0). */
    function lastDigit(price, pipSize) {
        var p = Number(price);
        if (!isFinite(p)) return null;
        var s = p.toFixed(Math.max(0, pipSize | 0));
        var d = s.charCodeAt(s.length - 1) - 48;
        return d >= 0 && d <= 9 ? d : null;
    }

    function digitsFromPrices(prices, pipSize) {
        var out = [];
        for (var i = 0; i < prices.length; i++) {
            var d = lastDigit(prices[i], pipSize);
            if (d !== null) out.push(d);
        }
        return out;
    }

    /** Analyse the most recent `n` digits (oldest -> newest order in, last element is newest). */
    function distribution(digits, n) {
        var w = n > 0 ? digits.slice(-n) : digits.slice();
        var counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        w.forEach(function (d) { counts[d]++; });
        var total = w.length;
        var pct = counts.map(function (c) { return total ? (c / total) * 100 : 0; });
        var hot = 0, cold = 0;
        for (var i = 1; i < 10; i++) {
            if (counts[i] > counts[hot]) hot = i;
            if (counts[i] < counts[cold]) cold = i;
        }
        return { total: total, counts: counts, pct: pct, hottest: total ? hot : null, coldest: total ? cold : null,
                 latest: total ? w[total - 1] : null };
    }

    /** Even/odd counts, percentages, current streak and longest streaks. */
    function evenOdd(digits, n) {
        var w = n > 0 ? digits.slice(-n) : digits.slice();
        var even = 0, odd = 0, maxEven = 0, maxOdd = 0, run = 0, runType = null;
        w.forEach(function (d) {
            var t = d % 2 === 0 ? 'even' : 'odd';
            if (t === 'even') even++; else odd++;
            if (t === runType) run++; else { runType = t; run = 1; }
            if (t === 'even' && run > maxEven) maxEven = run;
            if (t === 'odd' && run > maxOdd) maxOdd = run;
        });
        var total = w.length;
        return {
            total: total, even: even, odd: odd,
            evenPct: total ? (even / total) * 100 : 0, oddPct: total ? (odd / total) * 100 : 0,
            currentStreak: { type: runType, length: total ? run : 0 },
            maxEvenStreak: maxEven, maxOddStreak: maxOdd
        };
    }

    /** Deriv definitions: Over wins if last digit > barrier, Under wins if last digit < barrier. Equal is a loss for both. */
    function overUnder(digits, barrier, n) {
        var w = n > 0 ? digits.slice(-n) : digits.slice();
        var over = 0, under = 0, equal = 0, runOver = 0, runUnder = 0, maxOver = 0, maxUnder = 0;
        var cur = { type: null, length: 0 };
        w.forEach(function (d) {
            var t = d > barrier ? 'over' : d < barrier ? 'under' : 'equal';
            if (t === 'over') { over++; runOver++; runUnder = 0; if (runOver > maxOver) maxOver = runOver; }
            else if (t === 'under') { under++; runUnder++; runOver = 0; if (runUnder > maxUnder) maxUnder = runUnder; }
            else { equal++; runOver = 0; runUnder = 0; }
            if (t === cur.type) cur.length++; else cur = { type: t, length: 1 };
        });
        var total = w.length;
        var pct = function (x) { return total ? (x / total) * 100 : 0; };
        // Theoretical probabilities for a uniform digit.
        return {
            total: total, barrier: barrier, over: over, under: under, equal: equal,
            overPct: pct(over), underPct: pct(under), equalPct: pct(equal),
            theoreticalOverPct: (9 - barrier) * 10, theoreticalUnderPct: barrier * 10,
            currentStreak: cur, maxOverStreak: maxOver, maxUnderStreak: maxUnder
        };
    }

    /** Percentage points deviation of observed vs expected, to flag bias without overstating it. */
    function bias(observedPct, expectedPct) { return observedPct - expectedPct; }

    /** Accepts Deriv ticks_history payloads (history.prices / history.times) and tick messages. */
    function parseHistory(msg) {
        var h = msg && msg.history;
        if (!h || !Array.isArray(h.prices)) return null;
        return {
            prices: h.prices.map(Number),
            times: (h.times || []).map(Number),
            pipSize: msg.pip_size != null ? Number(msg.pip_size) : null
        };
    }

    function parseTick(msg) {
        var t = msg && msg.tick;
        if (!t) return null;
        var price = t.quote != null ? t.quote : t.price;
        if (price == null) return null;
        return {
            price: Number(price), epoch: Number(t.epoch),
            symbol: t.symbol || t.underlying_symbol || null,
            pipSize: t.pip_size != null ? Number(t.pip_size) : null,
            subscriptionId: msg.subscription && msg.subscription.id
        };
    }


    /* ------------------------------------------------------------------------------------------
     * Signal engine. Honest by construction: it measures whether ANY predictive structure exists
     * in the loaded digits (walk-forward, out-of-sample) and only reports an edge when that
     * evidence is far stronger than chance. Digits of Deriv synthetic indices are designed to be
     * random, so the expected verdict is "no edge".
     * ---------------------------------------------------------------------------------------- */

    function lgamma(x) {
        var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
        var y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t);
        var ser = 1.000000000190015;
        for (var j = 0; j < 6; j++) ser += c[j] / ++y;
        return -t + Math.log(2.5066282746310005 * ser / x);
    }

    /** Upper regularised incomplete gamma Q(a, x). */
    function gammaQ(a, x) {
        if (x <= 0) return 1;
        var gln = lgamma(a);
        if (x < a + 1) {
            var ap = a, sum = 1 / a, del = sum;
            for (var n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
            return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
        }
        var b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
        for (var i = 1; i < 500; i++) {
            var an = -i * (i - a); b += 2;
            d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
            c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
            d = 1 / d; var del2 = d * c; h *= del2;
            if (Math.abs(del2 - 1) < 1e-12) break;
        }
        return Math.exp(-x + a * Math.log(x) - gln) * h;
    }

    function chiSquareP(stat, df) { return gammaQ(df / 2, stat / 2); }

    function normalCdf(z) { return 0.5 * (1 + erf(z / Math.SQRT2)); }
    function erf(x) {
        var t = 1 / (1 + 0.3275911 * Math.abs(x));
        var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
        return x >= 0 ? y : -y;
    }

    var EVEN = [0, 2, 4, 6, 8];
    var LN10 = Math.log(10);

    /** Classical randomness tests on the loaded digits. */
    function randomnessTests(digits) {
        var n = digits.length, out = { n: n };
        if (n < 100) return out;
        var counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], i;
        digits.forEach(function (d) { counts[d]++; });
        var e = n / 10, chi = 0;
        counts.forEach(function (c) { chi += (c - e) * (c - e) / e; });
        out.uniformity = { stat: chi, df: 9, p: chiSquareP(chi, 9) };
        var nEven = 0; digits.forEach(function (d) { if (d % 2 === 0) nEven++; });
        var zp = (nEven - n / 2) / Math.sqrt(n / 4);
        out.parity = { evenPct: nEven / n * 100, z: zp, p: 2 * (1 - normalCdf(Math.abs(zp))) };
        // even/odd runs (Wald-Wolfowitz)
        var n1 = 0, runs = 1;
        for (i = 0; i < n; i++) { if (digits[i] % 2 === 0) n1++; if (i > 0 && (digits[i] % 2) !== (digits[i - 1] % 2)) runs++; }
        var n2 = n - n1;
        if (n1 > 0 && n2 > 0) {
            var mu = 2 * n1 * n2 / n + 1, v = (mu - 1) * (mu - 2) / (n - 1);
            var z = v > 0 ? (runs - mu) / Math.sqrt(v) : 0;
            out.runs = { z: z, p: 2 * (1 - normalCdf(Math.abs(z))) };
        }
        // lag-1 autocorrelation of the digit values
        var mean = 4.5, num = 0, den = 0;
        for (i = 0; i < n; i++) { den += (digits[i] - mean) * (digits[i] - mean); if (i > 0) num += (digits[i] - mean) * (digits[i - 1] - mean); }
        var r = den ? num / den : 0, zr = r * Math.sqrt(n);
        out.autocorr = { r: r, z: zr, p: 2 * (1 - normalCdf(Math.abs(zr))) };
        // serial independence: digit -> next digit transition table (needs enough data)
        if (n >= 800) {
            var T = [], row = [], a, b;
            for (a = 0; a < 10; a++) { T.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); row.push(0); }
            for (i = 1; i < n; i++) { T[digits[i - 1]][digits[i]]++; row[digits[i - 1]]++; }
            var ch2 = 0, tot = n - 1;
            for (a = 0; a < 10; a++) for (b = 0; b < 10; b++) {
                var ex = row[a] * counts[b] / tot;
                if (ex > 0) ch2 += (T[a][b] - ex) * (T[a][b] - ex) / ex;
            }
            out.serial = { stat: ch2, df: 81, p: chiSquareP(ch2, 81) };
        }
        return out;
    }

    /**
     * One online pass: five predictive models + Bayesian model averaging, scored out-of-sample.
     *  uniform  - 10% each (the "no structure" baseline, always in the mix)
     *  freq     - Dirichlet(1) frequencies over all history
     *  recent   - exponentially decayed frequencies (half-life ~70 ticks)
     *  markov1  - next digit given previous digit, shrunk toward freq
     *  markov2  - next digit given previous two digits, shrunk toward markov1
     * Returns the prediction for the NEXT digit plus walk-forward diagnostics.
     */
    function ensembleWalk(digits, opts) {
        opts = opts || {};
        var burn = opts.burn != null ? opts.burn : 100, rtp = opts.rtp || 0.975, margin = opts.margin != null ? opts.margin : 0.01;
        var bets = opts.bets || [];
        var n = digits.length, M = 5, names = ['uniform', 'freq', 'recent', 'markov1', 'markov2'];
        var cnt = new Float64Array(10), dec = new Float64Array(10), decW = 0, lam = 0.99;
        var T1 = new Float64Array(100), R1 = new Float64Array(10), T2 = new Float64Array(1000), R2 = new Float64Array(100);
        var score = new Float64Array(M), gamma = 0.995, K1 = 20, K2 = 20;
        var pm = [], m, d, t;
        for (m = 0; m < M; m++) pm.push(new Float64Array(10));
        var ens = new Float64Array(10);
        var gainSum = 0, gainSq = 0, gainN = 0, eoHit = 0, eoN = 0;
        var tally = bets.map(function () { return { placed: 0, won: 0, pnl: 0 }; });

        function predict(prev, prev2, nSeen) {
            var i;
            for (i = 0; i < 10; i++) pm[0][i] = 0.1;
            for (i = 0; i < 10; i++) pm[1][i] = (cnt[i] + 1) / (nSeen + 10);
            for (i = 0; i < 10; i++) pm[2][i] = (dec[i] + 1) / (decW + 10);
            for (i = 0; i < 10; i++) {
                pm[3][i] = prev >= 0 ? (T1[prev * 10 + i] + K1 * pm[1][i]) / (R1[prev] + K1) : pm[1][i];
            }
            for (i = 0; i < 10; i++) {
                pm[4][i] = (prev >= 0 && prev2 >= 0) ? (T2[(prev2 * 10 + prev) * 10 + i] + K2 * pm[3][i]) / (R2[prev2 * 10 + prev] + K2) : pm[3][i];
            }
            var mx = -1e300, w = new Float64Array(M), sw = 0;
            for (m = 0; m < M; m++) if (score[m] > mx) mx = score[m];
            for (m = 0; m < M; m++) { w[m] = Math.exp(score[m] - mx); sw += w[m]; }
            for (i = 0; i < 10; i++) { var s = 0; for (m = 0; m < M; m++) s += w[m] * pm[m][i]; ens[i] = s / sw; }
            return w.map(function (x) { return x / sw; });
        }

        var weights;
        for (t = 0; t <= n; t++) {
            var prev = t >= 1 ? digits[t - 1] : -1, prev2 = t >= 2 ? digits[t - 2] : -1;
            weights = predict(prev, prev2, t);
            if (t === n) break;
            d = digits[t];
            if (t >= burn) {
                var g = Math.log(ens[d]) - Math.log(0.1);
                gainSum += g; gainSq += g * g; gainN++;
                var pe = 0; EVEN.forEach(function (x) { pe += ens[x]; });
                if (pe !== 0.5) { eoN++; if ((pe > 0.5) === (d % 2 === 0)) eoHit++; }
                for (var b = 0; b < bets.length; b++) {
                    var pb = 0; for (var k = 0; k < 10; k++) if (bets[b].test(k)) pb += ens[k];
                    if (pb > bets[b].fair / rtp + margin) {
                        tally[b].placed++;
                        if (bets[b].test(d)) { tally[b].won++; tally[b].pnl += rtp / bets[b].fair - 1; } else tally[b].pnl -= 1;
                    }
                }
            }
            for (m = 0; m < M; m++) score[m] = gamma * score[m] + Math.log(pm[m][d]);
            // update state with the observed digit
            for (var q = 0; q < 10; q++) dec[q] *= lam;
            decW = decW * lam + 1; dec[d] += 1; cnt[d]++;
            if (prev >= 0) { T1[prev * 10 + d]++; R1[prev]++; }
            if (prev >= 0 && prev2 >= 0) { T2[(prev2 * 10 + prev) * 10 + d]++; R2[prev2 * 10 + prev]++; }
        }

        var mean = gainN ? gainSum / gainN : 0;
        var sd = gainN > 1 ? Math.sqrt(Math.max(0, (gainSq - gainN * mean * mean) / (gainN - 1))) : 0;
        var z = gainN > 1 && sd > 0 ? mean / (sd / Math.sqrt(gainN)) : 0;
        var weightOut = {}; names.forEach(function (nm, i) { weightOut[nm] = weights[i]; });
        return {
            next: Array.prototype.slice.call(ens), weights: weightOut, scored: gainN,
            gain: { mean: mean, z: z },   // mean log-gain per tick over uniform (nats); null hypothesis: <= 0
            evenOdd: { n: eoN, hits: eoHit, acc: eoN ? eoHit / eoN : 0, z: eoN ? (eoHit - eoN / 2) / Math.sqrt(eoN / 4) : 0 },
            bets: bets.map(function (b, i) { return { id: b.id, placed: tally[i].placed, won: tally[i].won, pnl: tally[i].pnl }; })
        };
    }

    var MIN_TICKS = 500;      // below this the engine refuses to call an edge
    var Z_EDGE = 2.0;         // out-of-sample walk-forward z needed to call an edge (random data: p99.9 ~ 1.2)
    var P_EDGE = 0.001;       // a classic test must beat this on the full sample ...
    var P_HALF = 0.10;        // ... and still look suspicious (p below this, same direction) in BOTH halves

    function halves(digits) { var h = digits.length >> 1; return [digits.slice(0, h), digits.slice(h)]; }

    /** Which classic randomness tests show a significant, replicated deviation. */
    function replicatedFindings(digits, full) {
        var out = [], hv = halves(digits), a = randomnessTests(hv[0]), b = randomnessTests(hv[1]);
        function chk(key, label) {
            if (!full[key] || !a[key] || !b[key]) return;
            if (full[key].p < P_EDGE && a[key].p < P_HALF && b[key].p < P_HALF) {
                if (key === 'parity' && (a[key].z > 0) !== (b[key].z > 0)) return;
                out.push({ key: key, label: label, p: full[key].p });
            }
        }
        chk('parity', 'Even/odd imbalance'); chk('uniformity', 'Uneven digit frequencies');
        chk('serial', 'Digit-to-next-digit dependence'); chk('runs', 'Even/odd streak pattern'); chk('autocorr', 'Digit autocorrelation');
        return out;
    }

    /** Full analysis: tests + ensemble + per-bet probabilities and a verdict. */
    function analyze(digits, opts) {
        opts = opts || {};
        var rtp = opts.rtp || 0.975, barrier = opts.barrier != null ? opts.barrier : 4;
        var defs = [{ id: 'Even', fair: 0.5, test: function (d) { return d % 2 === 0; } },
                    { id: 'Odd', fair: 0.5, test: function (d) { return d % 2 === 1; } }];
        for (var k = 0; k <= 8; k++) (function (kk) { defs.push({ id: 'Over ' + kk, fair: (9 - kk) / 10, test: function (d) { return d > kk; } }); })(k);
        for (var j = 1; j <= 9; j++) (function (jj) { defs.push({ id: 'Under ' + jj, fair: jj / 10, test: function (d) { return d < jj; } }); })(j);
        var focus = defs.filter(function (b) { return b.id === 'Even' || b.id === 'Odd' || b.id === 'Over ' + barrier || b.id === 'Under ' + barrier; });
        var n = digits.length;
        var walk = ensembleWalk(digits, { rtp: rtp, bets: focus });
        var tests = randomnessTests(digits);
        var candidates = defs.map(function (b) {
            var p = 0; for (var d = 0; d < 10; d++) if (b.test(d)) p += walk.next[d];
            var be = b.fair / rtp;
            return { id: b.id, p: p, fair: b.fair, breakeven: be, edge: p - be, ev: p * rtp / b.fair - 1 };
        }).sort(function (a, b) { return b.edge - a.edge; });
        var enough = n >= MIN_TICKS;
        var findings = enough ? replicatedFindings(digits, tests) : [];
        var edgeDetected = enough && ((walk.gain.z >= Z_EDGE && walk.gain.mean > 0) || findings.length > 0);
        var strongest = Math.min.apply(null, findings.map(function (f) { return f.p; }).concat([1]));
        var strength = !edgeDetected ? 'none' : (strongest < 1e-6 || walk.gain.z >= 5) ? 'strong' : (strongest < 1e-4 || walk.gain.z >= 3.5) ? 'moderate' : 'weak';
        var best = candidates[0];
        var signal = edgeDetected && best.edge > 0.01 ? best : null;
        return { n: n, enough: enough, tests: tests, findings: findings, walk: walk, candidates: candidates, edgeDetected: edgeDetected,
                 strength: strength, signal: signal, zThreshold: Z_EDGE, minTicks: MIN_TICKS, rtp: rtp };
    }

    return { analyze: analyze, ensembleWalk: ensembleWalk, randomnessTests: randomnessTests, chiSquareP: chiSquareP, lastDigit: lastDigit, digitsFromPrices: digitsFromPrices, distribution: distribution,
             evenOdd: evenOdd, overUnder: overUnder, bias: bias, parseHistory: parseHistory, parseTick: parseTick };
});
