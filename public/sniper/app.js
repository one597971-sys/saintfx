(function () {
    'use strict';
    var E = window.SniperEngine;
    var WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
    var MARKETS = [
        ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
        ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'],
        ['1HZ10V', 'Volatility 10 (1s) Index'], ['1HZ15V', 'Volatility 15 (1s) Index'], ['1HZ25V', 'Volatility 25 (1s) Index'],
        ['1HZ30V', 'Volatility 30 (1s) Index'], ['1HZ50V', 'Volatility 50 (1s) Index'], ['1HZ75V', 'Volatility 75 (1s) Index'],
        ['1HZ90V', 'Volatility 90 (1s) Index'], ['1HZ100V', 'Volatility 100 (1s) Index']
    ];
    var FIELDS = [
        ['ema1', 'EMA 1', 'int', 1], ['ema2', 'EMA 2', 'int', 1], ['ema3', 'EMA 3', 'int', 1],
        ['atrLen', 'ATR length', 'int', 1], ['atrMult', 'ATR multiplier (vol filter)', 'num', 0.1], ['lookback', 'ATR lookback', 'int', 1],
        ['tpMult', 'TP ATR multiplier', 'num', 0.1], ['slMult', 'SL ATR multiplier', 'num', 0.1],
        ['startHour', 'Start hour (0–23)', 'int', 1], ['endHour', 'End hour (0–23)', 'int', 1], ['maxPerDay', 'Max trades per day', 'int', 1],
        ['stake', 'Stake (USD)', 'num', 0.01], ['cooldown', 'Min bars between signals', 'int', 1]
    ];
    var $ = function (id) { return document.getElementById(id); };
    var S = { ws: null, symbol: 'R_100', gran: 60, candles: [], ticksMode: false, subId: null, reqId: 0, retry: 0, timer: null,
              cfg: load('cfg', {}), view: { count: 80, right: null }, res: null, notified: {}, notif: false, hover: null };
    S.cfg = Object.assign({}, E.DEFAULTS, S.cfg);
    S.symbol = load('symbol', 'R_100'); S.gran = +load('gran', 60);

    function load(k, d) { try { var v = localStorage.getItem('sniper:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
    function save(k, v) { try { localStorage.setItem('sniper:' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
    function fmt(x) { if (x === null || x === undefined || isNaN(x)) return '–'; var a = Math.abs(x); return x.toFixed(a >= 1000 ? 2 : a >= 100 ? 3 : 4); }
    function hhmm(t) { var d = new Date(t * 1000); return (S.cfg.tz === 'local' ? d.toLocaleString() : d.toISOString().replace('T', ' ').slice(5, 16) + ' UTC'); }
    function status(kind, text) { var s = $('status'); s.className = 'status ' + kind; s.querySelector('b').textContent = text; }
    function banner(msg) { var b = $('banner'); if (!msg) { b.hidden = true; return; } b.textContent = msg; b.hidden = false; }

    /* ---------- UI setup ---------- */
    MARKETS.forEach(function (m) { var o = document.createElement('option'); o.value = m[0]; o.textContent = m[1]; $('market').appendChild(o); });
    $('market').value = S.symbol; $('tf').value = String(S.gran);
    $('zoom').value = String(load('zoom', 80)); S.view.count = +$('zoom').value;

    var sg = $('settings');
    FIELDS.forEach(function (f) {
        var d = document.createElement('div'); d.className = 'field';
        d.innerHTML = '<label for="s_' + f[0] + '">' + f[1] + '</label><input id="s_' + f[0] + '" type="number" step="' + f[3] + '" min="0">';
        sg.appendChild(d);
        d.querySelector('input').addEventListener('change', function (e) {
            var v = f[2] === 'int' ? parseInt(e.target.value, 10) : parseFloat(e.target.value);
            if (!isFinite(v) || v < 0) { e.target.value = S.cfg[f[0]]; return; }
            S.cfg[f[0]] = v; save('cfg', S.cfg); recompute();
        });
    });
    [['useVol', 'Use volatility filter'], ['alerts', 'Enable alerts (counts toward daily cap)']].forEach(function (c) {
        var d = document.createElement('div'); d.className = 'field check';
        d.innerHTML = '<input id="s_' + c[0] + '" type="checkbox"><label for="s_' + c[0] + '" style="text-transform:none;font-size:14px;color:inherit">' + c[1] + '</label>';
        sg.appendChild(d);
        d.querySelector('input').addEventListener('change', function (e) { S.cfg[c[0]] = e.target.checked; save('cfg', S.cfg); recompute(); });
    });
    var tzd = document.createElement('div'); tzd.className = 'field';
    tzd.innerHTML = '<label for="s_tz">Trading-hours clock</label><select id="s_tz"><option value="utc">UTC (Deriv server time)</option><option value="local">My device time</option></select>';
    sg.appendChild(tzd);
    tzd.querySelector('select').addEventListener('change', function (e) { S.cfg.tz = e.target.value; save('cfg', S.cfg); recompute(); });
    function syncSettings() {
        FIELDS.forEach(function (f) { $('s_' + f[0]).value = S.cfg[f[0]]; });
        $('s_useVol').checked = !!S.cfg.useVol; $('s_alerts').checked = !!S.cfg.alerts; $('s_tz').value = S.cfg.tz;
    }
    syncSettings(); scalpUi();
    $('reset').addEventListener('click', function () { S.cfg = Object.assign({}, E.DEFAULTS); save('cfg', S.cfg); syncSettings(); scalpUi(); recompute(); });

    $('market').addEventListener('change', function () { S.symbol = $('market').value; save('symbol', S.symbol); S.view.right = null; subscribe(); try { window.parent.postMessage({ type: 'sniper:symbol', symbol: S.symbol }, location.origin); } catch (e) { /* ignore */ } });
    $('tf').addEventListener('change', function () { S.gran = +$('tf').value; save('gran', S.gran); S.view.right = null; subscribe(); });
    $('zoom').addEventListener('change', function () { S.view.count = +$('zoom').value; save('zoom', S.view.count); draw(); });
    // Scalp preset: faster EMAs, 1:1 TP/SL, no volatility filter, 24h window, 3-bar cooldown, 30s candles.
    var swingCfg = null;
    function scalpUi() { var on = !!S.cfg.scalp; $('scalpBtn').textContent = 'Scalp mode: ' + (on ? 'on' : 'off'); $('scalpBtn').setAttribute('aria-pressed', on ? 'true' : 'false'); }
    $('scalpBtn').addEventListener('click', function () {
        if (!S.cfg.scalp) { swingCfg = Object.assign({}, S.cfg); S.cfg = Object.assign({}, S.cfg, E.SCALP, { scalp: true }); S.gran = 30; $('tf').value = '30'; }
        else { S.cfg = Object.assign({}, E.DEFAULTS, swingCfg || {}, { scalp: false }); S.gran = 60; $('tf').value = '60'; }
        save('cfg', S.cfg); save('gran', S.gran); syncSettings(); scalpUi(); S.view.right = null; subscribe();
    });
    $('notifBtn').addEventListener('click', function () {
        if (!('Notification' in window)) { S.notif = true; $('notifBtn').textContent = 'Sound alerts on'; return; }
        Notification.requestPermission().then(function (p) { S.notif = true; $('notifBtn').textContent = p === 'granted' ? 'Alerts on' : 'Sound alerts on'; beep(); });
    });
    window.addEventListener('message', function (ev) {
        if (ev.origin !== location.origin || !ev.data) return;
        if (ev.data.type === 'analysis:set-symbol' && ev.data.symbol && ev.data.symbol !== S.symbol && MARKETS.some(function (m) { return m[0] === ev.data.symbol; })) {
            S.symbol = ev.data.symbol; $('market').value = S.symbol; save('symbol', S.symbol); S.view.right = null; subscribe();
        }
    });

    /* ---------- Data ---------- */
    function send(o) { if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify(o)); return true; } return false; }
    function connect() {
        status('busy', 'Connecting…');
        var ws; try { ws = new WebSocket(WS_URL); } catch (e) { return reconnect(); }
        S.ws = ws;
        ws.onopen = function () { S.retry = 0; subscribe(); };
        ws.onmessage = onMessage;
        ws.onerror = function () { /* onclose handles it */ };
        ws.onclose = function () { if (S.ws === ws) reconnect(); };
    }
    function reconnect() {
        status('err', 'Disconnected – retrying…');
        clearTimeout(S.timer); S.timer = setTimeout(connect, Math.min(15000, 1000 * Math.pow(2, S.retry++)));
    }
    function subscribe(forceTicks) {
        if (S.subId) { send({ forget: S.subId }); S.subId = null; }
        S.ticksMode = !!forceTicks || S.gran < 60; S.candles = []; S.res = null; S.reqId++; draw(); render();
        status('busy', 'Loading ' + S.symbol + '…');
        if (S.ticksMode) send({ ticks_history: S.symbol, adjust_start_time: 1, count: 5000, end: 'latest', style: 'ticks', subscribe: 1, req_id: S.reqId });
        else send({ ticks_history: S.symbol, adjust_start_time: 1, count: 500, end: 'latest', style: 'candles', granularity: S.gran, subscribe: 1, req_id: S.reqId });
    }
    function bucket(t) { return Math.floor(t / S.gran) * S.gran; }
    function addTick(t, q) {
        var b = bucket(t), last = S.candles[S.candles.length - 1];
        if (last && last.time === b) { last.high = Math.max(last.high, q); last.low = Math.min(last.low, q); last.close = q; }
        else if (!last || b > last.time) S.candles.push({ time: b, open: q, high: q, low: q, close: q });
    }
    function onMessage(ev) {
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.error) {
            if (m.req_id && m.req_id !== S.reqId) return;
            if (!S.ticksMode && /candle|granularity|style/i.test(m.error.message || '')) { return subscribe(true); }
            status('err', 'Error'); return banner(m.error.message || 'Request failed');
        }
        if (m.req_id && m.req_id !== S.reqId) { if (m.subscription && m.subscription.id) send({ forget: m.subscription.id }); return; }
        if (m.subscription && m.subscription.id) S.subId = m.subscription.id;
        banner('');
        if (m.msg_type === 'candles' && m.candles) {
            S.candles = m.candles.map(function (c) { return { time: +c.epoch, open: +c.open, high: +c.high, low: +c.low, close: +c.close }; });
            first();
        } else if (m.msg_type === 'ohlc' && m.ohlc && !S.ticksMode) {
            var o = m.ohlc, k = { time: +o.open_time, open: +o.open, high: +o.high, low: +o.low, close: +o.close }, last = S.candles[S.candles.length - 1];
            if (last && last.time === k.time) S.candles[S.candles.length - 1] = k; else if (!last || k.time > last.time) S.candles.push(k);
            recompute();
        } else if (m.msg_type === 'history' && m.history && S.ticksMode) {
            S.candles = []; m.history.times.forEach(function (t, i) { addTick(+t, +m.history.prices[i]); }); first();
        } else if (m.msg_type === 'tick' && m.tick && S.ticksMode) { addTick(+m.tick.epoch, +m.tick.quote); recompute(); }
    }
    function first() {
        status('live', 'Live · ' + (S.ticksMode ? 'from ticks' : S.gran / 60 + 'm candles'));
        // Seed notified set so historical signals don't fire alerts on load.
        var r = E.compute(S.candles, S.cfg, S.candles.length - 2); S.notified = {};
        r.signals.forEach(function (s) { S.notified[S.symbol + '|' + S.gran + '|' + s.time] = 1; });
        recompute(true);
    }

    /* ---------- Compute + alerts ---------- */
    function recompute(silent) {
        if (!S.candles.length) return;
        S.res = E.compute(S.candles, S.cfg, S.candles.length - 2); // last candle is still forming
        S.res.stats = E.stats(S.res.signals, S.cfg);
        if (!silent) S.res.signals.forEach(function (s) {
            var key = S.symbol + '|' + S.gran + '|' + s.time;
            if (!S.notified[key]) { S.notified[key] = 1; fire(s); }
        });
        render(); draw();
    }
    function sigText(s) { return s.side + ' ' + S.symbol + ' Entry:' + fmt(s.entry) + ' TP:' + fmt(s.tp) + ' SL:' + fmt(s.sl); }
    function fire(s) {
        if (!S.cfg.alerts || !S.notif) return;
        beep();
        try { if ('Notification' in window && Notification.permission === 'granted') new Notification('SAINT Sniper — ' + s.side, { body: sigText(s) + '\n' + E.alertJson(s, S.symbol) }); } catch (e) { /* ignore */ }
    }
    var actx;
    function beep() {
        try {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            var o = actx.createOscillator(), g = actx.createGain(); o.connect(g); g.connect(actx.destination);
            o.frequency.value = 880; g.gain.setValueAtTime(0.15, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.4);
            o.start(); o.stop(actx.currentTime + 0.4);
        } catch (e) { /* ignore */ }
    }

    /* ---------- Render text UI ---------- */
    function render() {
        var st = S.res ? S.res.stats : { total: 0, tp: 0, sl: 0, open: 0, winRate: null, expectancyR: null, breakevenWin: 1 / (1 + S.cfg.tpMult / S.cfg.slMult) };
        var cards = [
            ['Signals', st.total], ['TP hit', st.tp], ['SL hit', st.sl], ['Open', st.open],
            ['Win rate', st.winRate === null ? '–' : (st.winRate * 100).toFixed(0) + '%'],
            ['Breakeven win rate', (st.breakevenWin * 100).toFixed(0) + '%'],
            ['Expectancy / trade', st.expectancyR === null ? '–' : (st.expectancyR >= 0 ? '+' : '') + st.expectancyR.toFixed(2) + 'R']
        ];
        $('stats').innerHTML = cards.map(function (c) { return '<div class="card"><span>' + c[0] + '</span><strong>' + c[1] + '</strong></div>'; }).join('');
        var tb = document.querySelector('#sig-table tbody'); tb.innerHTML = '';
        var sigs = S.res ? S.res.signals.slice().reverse() : [];
        sigs.slice(0, 50).forEach(function (s) {
            var tr = document.createElement('tr');
            var res = s.outcome === 'tp' ? '<span class="tp">TP</span>' : s.outcome === 'sl' ? '<span class="sl">SL</span>' : 'open';
            tr.innerHTML = '<td>' + hhmm(s.time) + '</td><td class="' + s.side.toLowerCase() + '">' + s.side + '</td><td>' + fmt(s.entry) + '</td><td>' + fmt(s.tp) + '</td><td>' + fmt(s.sl) + '</td><td>' + res + '</td><td><button type="button" aria-label="Copy ' + s.side + ' alert JSON">Copy</button></td>';
            tr.querySelector('button').addEventListener('click', function (e) {
                var txt = sigText(s) + ' ' + E.alertJson(s, S.symbol);
                var done = function () { e.target.textContent = 'Copied'; setTimeout(function () { e.target.textContent = 'Copy'; }, 1200); };
                if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, function () {}); else done();
            });
            tb.appendChild(tr);
        });
        $('latest').textContent = sigs.length ? 'Latest: ' + sigText(sigs[0]) + ' (' + hhmm(sigs[0].time) + ')' : 'No signal yet on this market. The volatility filter and trading hours are strict, so signals are rare.';
    }

    /* ---------- Chart ---------- */
    var cv = $('chart'), cx = cv.getContext('2d');
    var M = { l: 8, r: 62, t: 10, b: 22 };
    function size() {
        var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        cx.setTransform(dpr, 0, 0, dpr, 0, 0); return { w: w, h: h };
    }
    function range() {
        var n = S.candles.length, right = S.view.right === null ? n : Math.min(n, Math.max(S.view.count, S.view.right));
        var start = Math.max(0, right - S.view.count);
        return { start: start, end: right };
    }
    var geo = null;
    function draw() {
        var d = size(), W = d.w, H = d.h, n = S.candles.length;
        cx.clearRect(0, 0, W, H);
        if (!n) { cx.fillStyle = '#9aa6bf'; cx.font = '14px system-ui'; cx.fillText('Loading candles…', 16, 28); return; }
        var rg = range(), res = S.res, vis = S.candles.slice(rg.start, rg.end);
        var hi = -Infinity, lo = Infinity;
        vis.forEach(function (c) { hi = Math.max(hi, c.high); lo = Math.min(lo, c.low); });
        if (res) for (var i = rg.start; i < rg.end; i++) [res.ema1, res.ema2, res.ema3].forEach(function (a) { hi = Math.max(hi, a[i]); lo = Math.min(lo, a[i]); });
        var pad = (hi - lo) * 0.08 || 1; hi += pad; lo -= pad;
        var cw = (W - M.l - M.r) / S.view.count, pw = H - M.t - M.b;
        var X = function (i) { return M.l + (i - rg.start + 0.5) * cw; };
        var Y = function (p) { return M.t + (hi - p) / (hi - lo) * pw; };
        geo = { X: X, Y: Y, rg: rg, cw: cw, W: W, H: H, hi: hi, lo: lo };

        cx.font = '11px ui-monospace,Menlo,Consolas,monospace'; cx.textBaseline = 'middle';
        // grid + price axis
        cx.strokeStyle = 'rgba(255,255,255,.07)'; cx.fillStyle = '#9aa6bf'; cx.lineWidth = 1;
        for (var g = 0; g <= 5; g++) { var p = lo + (hi - lo) * g / 5, y = Y(p); cx.beginPath(); cx.moveTo(M.l, y); cx.lineTo(W - M.r, y); cx.stroke(); cx.fillText(fmt(p), W - M.r + 4, y); }
        // volatility-filter shading
        if (res && S.cfg.useVol) { cx.fillStyle = 'rgba(148,163,184,.10)'; for (var v = rg.start; v < rg.end; v++) if (!res.volOk[v]) cx.fillRect(X(v) - cw / 2, M.t, cw, pw); }
        // time axis
        cx.fillStyle = '#9aa6bf'; cx.textBaseline = 'alphabetic';
        var step = Math.max(1, Math.round(S.view.count / 6));
        for (var t = rg.start; t < rg.end; t += step) { var dt = new Date(S.candles[t].time * 1000); var lbl = S.cfg.tz === 'local' ? dt.toTimeString().slice(0, 5) : dt.toISOString().slice(11, 16); cx.fillText(lbl, X(t) - 14, H - 6); }
        // candles
        var bw = Math.max(1, Math.min(cw * 0.7, 14));
        for (var k = rg.start; k < rg.end; k++) {
            var c = S.candles[k], up = c.close >= c.open, col = up ? '#22c55e' : '#ef4444';
            cx.strokeStyle = col; cx.fillStyle = col; cx.beginPath(); cx.moveTo(X(k), Y(c.high)); cx.lineTo(X(k), Y(c.low)); cx.stroke();
            var yo = Y(c.open), yc = Y(c.close); cx.fillRect(X(k) - bw / 2, Math.min(yo, yc), bw, Math.max(1, Math.abs(yc - yo)));
        }
        // EMAs
        if (res) [[res.ema1, '#22c55e'], [res.ema2, '#3b82f6'], [res.ema3, '#ef4444']].forEach(function (e) {
            cx.strokeStyle = e[1]; cx.lineWidth = 1.6; cx.beginPath();
            for (var q = rg.start; q < rg.end; q++) { if (q === rg.start) cx.moveTo(X(q), Y(e[0][q])); else cx.lineTo(X(q), Y(e[0][q])); } cx.stroke();
        });
        cx.lineWidth = 1;
        // signals: TP/SL segments + labels
        if (res) res.signals.forEach(function (s) {
            if (s.index < rg.start - 1 || s.index >= rg.end) return;
            var endI = Math.min(s.outcomeIndex !== null ? s.outcomeIndex : n - 1, s.index + 30), x0 = X(s.index), x1 = X(Math.max(endI, s.index + 3));
            [[s.tp, '#f59e0b'], [s.sl, '#ef4444']].forEach(function (l) { cx.strokeStyle = l[1]; cx.setLineDash([5, 4]); cx.beginPath(); cx.moveTo(x0, Y(l[0])); cx.lineTo(x1, Y(l[0])); cx.stroke(); });
            cx.setLineDash([]);
            var buy = s.side === 'BUY', c = S.candles[s.index], y = buy ? Y(c.low) + 18 : Y(c.high) - 18;
            cx.fillStyle = buy ? '#22c55e' : '#ef4444'; cx.beginPath();
            if (buy) { cx.moveTo(x0, y - 10); cx.lineTo(x0 - 6, y); cx.lineTo(x0 + 6, y); } else { cx.moveTo(x0, y + 10); cx.lineTo(x0 - 6, y); cx.lineTo(x0 + 6, y); }
            cx.fill(); cx.font = 'bold 11px system-ui'; cx.textAlign = 'center'; cx.fillText(s.side, x0, buy ? y + 12 : y - 4); cx.textAlign = 'start';
            if (s.outcome !== 'open') { cx.fillStyle = s.outcome === 'tp' ? '#22c55e' : '#ef4444'; cx.fillText(s.outcome.toUpperCase(), x1 + 4, Y(s.outcome === 'tp' ? s.tp : s.sl) - 4); }
        });
        // last price line
        var lc = S.candles[n - 1]; cx.strokeStyle = 'rgba(245,197,24,.6)'; cx.setLineDash([2, 3]); cx.beginPath(); cx.moveTo(M.l, Y(lc.close)); cx.lineTo(W - M.r, Y(lc.close)); cx.stroke(); cx.setLineDash([]);
        cx.fillStyle = '#f5c518'; cx.fillRect(W - M.r, Y(lc.close) - 8, M.r - 2, 16); cx.fillStyle = '#000'; cx.textBaseline = 'middle'; cx.fillText(fmt(lc.close), W - M.r + 3, Y(lc.close));
        // hover crosshair
        if (S.hover !== null && S.hover >= rg.start && S.hover < rg.end) { cx.strokeStyle = 'rgba(255,255,255,.3)'; cx.beginPath(); cx.moveTo(X(S.hover), M.t); cx.lineTo(X(S.hover), M.t + pw); cx.stroke(); }
    }
    function hoverAt(clientX) {
        if (!geo) return; var r = cv.getBoundingClientRect(), x = clientX - r.left;
        var i = Math.round((x - M.l) / geo.cw - 0.5) + geo.rg.start; i = Math.max(geo.rg.start, Math.min(geo.rg.end - 1, i)); S.hover = i;
        var c = S.candles[i], R = S.res;
        $('readout').textContent = hhmm(c.time) + '  O ' + fmt(c.open) + '  H ' + fmt(c.high) + '  L ' + fmt(c.low) + '  C ' + fmt(c.close) +
            (R ? '  EMA ' + fmt(R.ema1[i]) + ' / ' + fmt(R.ema2[i]) + ' / ' + fmt(R.ema3[i]) + '  ATR ' + fmt(R.atr[i]) : '');
        draw();
    }
    var drag = null;
    cv.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, right: range().end, moved: false }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function (e) {
        if (drag) {
            var di = Math.round((e.clientX - drag.x) / (geo ? geo.cw : 8));
            if (Math.abs(e.clientX - drag.x) > 4) drag.moved = true;
            if (drag.moved) { var nr = Math.max(S.view.count, Math.min(S.candles.length, drag.right - di)); S.view.right = nr >= S.candles.length ? null : nr; }
        }
        hoverAt(e.clientX);
    });
    cv.addEventListener('pointerup', function () { drag = null; });
    cv.addEventListener('pointerleave', function () { S.hover = null; draw(); });
    cv.addEventListener('wheel', function (e) { e.preventDefault(); var z = +$('zoom').value; var opts = [40, 80, 150, 300], i = opts.indexOf(z); i = Math.max(0, Math.min(3, i + (e.deltaY > 0 ? 1 : -1))); $('zoom').value = String(opts[i]); S.view.count = opts[i]; save('zoom', opts[i]); draw(); }, { passive: false });
    window.addEventListener('resize', draw);
    if (window.ResizeObserver) new ResizeObserver(draw).observe(cv);

    window.addEventListener('beforeunload', function () { if (S.ws) { try { S.ws.close(); } catch (e) { /* ignore */ } } });
    render(); draw(); connect();
    try { window.parent.postMessage({ type: 'sniper:ready' }, location.origin); } catch (e) { /* ignore */ }
})();
