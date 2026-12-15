/* Port of "ATR Sniper SMC DBot Ready" (Pine v6) to JavaScript. Pure functions, no DOM. */
(function (root) {
    'use strict';

    var DEFAULTS = {
        ema1: 5, ema2: 8, ema3: 10,
        useVol: true, atrLen: 14, atrMult: 1.5, lookback: 20,
        tpMult: 1.5, slMult: 1.0,
        alerts: true, startHour: 6, endHour: 22, maxPerDay: 3,
        stake: 0.35, tz: 'utc', cooldown: 0
    };
    var SCALP = { ema1: 3, ema2: 5, ema3: 8, useVol: false, atrLen: 14, atrMult: 1.0, lookback: 20, tpMult: 1.0, slMult: 1.0, startHour: 0, endHour: 23, maxPerDay: 20, cooldown: 3 };

    // Pine ta.ema: alpha = 2/(len+1), seeded with the first source value.
    function ema(src, len) {
        var a = 2 / (len + 1), out = [], prev;
        for (var i = 0; i < src.length; i++) { prev = i === 0 ? src[0] : a * src[i] + (1 - a) * prev; out.push(prev); }
        return out;
    }
    // Pine ta.rma (used by ta.atr): seeded with SMA of the first `len` values.
    function rma(src, len) {
        var out = new Array(src.length).fill(null), sum = 0;
        for (var i = 0; i < src.length; i++) {
            if (i < len - 1) sum += src[i];
            else if (i === len - 1) { sum += src[i]; out[i] = sum / len; }
            else out[i] = (out[i - 1] * (len - 1) + src[i]) / len;
        }
        return out;
    }
    function sma(src, len) {
        var out = new Array(src.length).fill(null);
        for (var i = len - 1; i < src.length; i++) {
            var s = 0, ok = true;
            for (var j = i - len + 1; j <= i; j++) { if (src[j] === null) { ok = false; break; } s += src[j]; }
            if (ok) out[i] = s / len;
        }
        return out;
    }
    function trueRange(c) {
        return c.map(function (k, i) {
            if (i === 0) return k.high - k.low;
            var pc = c[i - 1].close;
            return Math.max(k.high - k.low, Math.abs(k.high - pc), Math.abs(k.low - pc));
        });
    }
    function clock(t, tz) {
        var d = new Date(t * 1000);
        return tz === 'local'
            ? { hour: d.getHours(), day: d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate() }
            : { hour: d.getUTCHours(), day: d.getUTCFullYear() * 10000 + d.getUTCMonth() * 100 + d.getUTCDate() };
    }

    /**
     * candles: [{time (sec), open, high, low, close}], oldest first.
     * lastClosed: index of the last *closed* candle (signals only fire on closed bars, like barstate.isconfirmed).
     */
    function compute(candles, cfg, lastClosed) {
        cfg = Object.assign({}, DEFAULTS, cfg || {});
        var n = candles.length;
        if (lastClosed === undefined) lastClosed = n - 1;
        var close = candles.map(function (c) { return c.close; });
        var e1 = ema(close, cfg.ema1), e2 = ema(close, cfg.ema2), e3 = ema(close, cfg.ema3);
        var atr = rma(trueRange(candles), cfg.atrLen);
        var atrAvg = sma(atr, cfg.lookback);
        var volOk = [], signals = [];
        var tradesToday = 0, lastDay = null, lastSig = -1e9;

        for (var i = 0; i < n; i++) {
            var ok = cfg.useVol ? (atr[i] !== null && atrAvg[i] !== null && atr[i] >= atrAvg[i] * cfg.atrMult) : true;
            volOk.push(ok);

            var ck = clock(candles[i].time, cfg.tz);
            if (lastDay === null) lastDay = ck.day;
            if (ck.day !== lastDay) { tradesToday = 0; lastDay = ck.day; }

            if (i === 0 || atr[i] === null) continue;
            var bull = e1[i] > e2[i] && e1[i - 1] <= e2[i - 1] && e1[i] > e3[i];
            var bear = e1[i] < e2[i] && e1[i - 1] >= e2[i - 1] && e1[i] < e3[i];
            var inHours = cfg.startHour <= cfg.endHour
                ? (ck.hour >= cfg.startHour && ck.hour <= cfg.endHour)
                : (ck.hour >= cfg.startHour || ck.hour <= cfg.endHour);
            var confirmed = i <= lastClosed;
            var cap = tradesToday < cfg.maxPerDay;
            var buy = bull && ok && confirmed && inHours && cap;
            var sell = bear && ok && confirmed && inHours && cap;
            if (!buy && !sell) continue;
            if (i - lastSig <= (cfg.cooldown || 0)) continue; // scalp mode: no back-to-back signals
            lastSig = i;
            if (cfg.alerts) tradesToday += 1; // Pine only counts inside `if enableAlerts`
            var side = buy ? 'BUY' : 'SELL', px = close[i], a = atr[i];
            signals.push({
                index: i, time: candles[i].time, side: side, entry: px,
                tp: buy ? px + a * cfg.tpMult : px - a * cfg.tpMult,
                sl: buy ? px - a * cfg.slMult : px + a * cfg.slMult,
                atr: a, stake: cfg.stake, outcome: 'open', outcomeIndex: null
            });
        }

        // Simulated outcome on candle highs/lows. Same-candle TP+SL counts as SL (conservative).
        signals.forEach(function (s) {
            for (var j = s.index + 1; j <= lastClosed; j++) {
                var c = candles[j];
                var hitTp = s.side === 'BUY' ? c.high >= s.tp : c.low <= s.tp;
                var hitSl = s.side === 'BUY' ? c.low <= s.sl : c.high >= s.sl;
                if (hitSl) { s.outcome = 'sl'; s.outcomeIndex = j; break; }
                if (hitTp) { s.outcome = 'tp'; s.outcomeIndex = j; break; }
            }
        });
        return { ema1: e1, ema2: e2, ema3: e3, atr: atr, atrAvg: atrAvg, volOk: volOk, signals: signals, cfg: cfg };
    }

    function stats(signals, cfg) {
        var tp = 0, sl = 0, open = 0;
        signals.forEach(function (s) { if (s.outcome === 'tp') tp++; else if (s.outcome === 'sl') sl++; else open++; });
        var done = tp + sl, rTp = cfg.tpMult / cfg.slMult;
        return {
            total: signals.length, tp: tp, sl: sl, open: open,
            winRate: done ? tp / done : null,
            // expectancy in units of risk: win = +TP/SL ratio, loss = -1
            expectancyR: done ? (tp * rTp - sl) / done : null,
            breakevenWin: 1 / (1 + rTp)
        };
    }

    function alertJson(s, symbol) {
        return JSON.stringify({ signal: s.side, symbol: symbol, entry: +s.entry.toFixed(5), tp: +s.tp.toFixed(5), sl: +s.sl.toFixed(5), stake: s.stake });
    }

    var api = { DEFAULTS: DEFAULTS, SCALP: SCALP, compute: compute, stats: stats, alertJson: alertJson, ema: ema, rma: rma, sma: sma };
    if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SniperEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
