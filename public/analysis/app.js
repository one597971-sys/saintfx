(function () {
    'use strict';
    var C = window.AnalysisConfig, E = window.AnalysisEngine;
    var $ = function (id) { return document.getElementById(id); };

    var state = { ws: null, reqId: 0, subId: null, digits: [], pip: 2, price: null, lastEpoch: 0,
                  loaded: false, retries: 0, timer: null, reconnect: null, renderQueued: false };

    function fill(sel, items, fmt, def) {
        items.forEach(function (it) { var o = document.createElement('option'); o.value = it.v; o.textContent = it.t; sel.appendChild(o); });
        sel.value = def;
    }
    fill($('market'), C.markets.map(function (m) { return { v: m.id, t: m.name }; }), null, 'R_100');
    fill($('history'), C.historySizes.map(function (n) { return { v: n, t: n + ' ticks' }; }), null, 1000);
    fill($('window'), C.windowSizes.map(function (n) { return { v: n, t: n + ' ticks' }; }), null, 1000);
    fill($('barrier'), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return { v: n, t: String(n) }; }), null, 4);

    function setStatus(kind, text) { var s = $('status'); s.className = 'status ' + kind; s.querySelector('b').textContent = text; }
    function showError(text) { var b = $('banner'); b.hidden = !text; b.textContent = text || ''; }
    function send(obj) { if (state.ws && state.ws.readyState === 1) { state.ws.send(JSON.stringify(obj)); return true; } return false; }

    function inferPip(prices) {
        var m = 0; prices.forEach(function (p) { var s = String(p), i = s.indexOf('.'); if (i >= 0) m = Math.max(m, s.length - i - 1); });
        return m;
    }

    function connect() {
        clearTimeout(state.reconnect);
        setStatus('busy', 'Connecting…');
        var ws;
        try { ws = new WebSocket(C.wsUrl); } catch (e) { return scheduleReconnect(); }
        state.ws = ws;
        ws.onopen = function () { state.retries = 0; fetchHistory(); };
        ws.onmessage = onMessage;
        ws.onerror = function () { /* onclose follows */ };
        ws.onclose = function () {
            if (state.ws !== ws) return;
            state.subId = null;
            clearTimeout(state.timer);
            scheduleReconnect();
        };
    }

    function scheduleReconnect() {
        state.retries++;
        if (state.retries > 6) { setStatus('err', 'Disconnected'); showError('Could not reach Deriv. Check your connection, then press “Fetch history”.'); return; }
        var delay = Math.min(1000 * Math.pow(2, state.retries - 1), 15000);
        setStatus('busy', 'Reconnecting…');
        state.reconnect = setTimeout(connect, delay);
    }

    function fetchHistory() {
        if (!state.ws || state.ws.readyState !== 1) { state.retries = 0; return connect(); }
        if (state.subId) { send({ forget: state.subId }); state.subId = null; }
        state.reqId++;
        state.loaded = false;
        state.digits = [];
        var count = Math.min(Number($('history').value), C.maxTicksPerRequest);
        showError('');
        setStatus('busy', 'Loading ' + count + ' ticks…');
        $('refetch').disabled = true;
        render();
        send({ ticks_history: $('market').value, adjust_start_time: 1, count: count, end: 'latest', style: 'ticks', subscribe: 1, req_id: state.reqId });
        clearTimeout(state.timer);
        state.timer = setTimeout(function () {
            if (!state.loaded) { $('refetch').disabled = false; setStatus('err', 'No response'); showError('Deriv did not respond in time. Press “Fetch history” to retry.'); }
        }, 20000);
    }

    function onMessage(ev) {
        var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.error) {
            if (msg.req_id && msg.req_id !== state.reqId) return;
            clearTimeout(state.timer); $('refetch').disabled = false;
            setStatus('err', 'Error'); showError(msg.error.message || 'Request failed (' + (msg.error.code || 'unknown') + ').');
            return;
        }
        var h = E.parseHistory(msg);
        if (h) {
            if (msg.req_id !== state.reqId) { if (msg.subscription && msg.subscription.id) send({ forget: msg.subscription.id }); return; }
            clearTimeout(state.timer);
            state.pip = h.pipSize != null ? h.pipSize : inferPip(h.prices);
            state.digits = E.digitsFromPrices(h.prices, state.pip);
            state.price = h.prices.length ? h.prices[h.prices.length - 1] : null;
            state.lastEpoch = h.times.length ? h.times[h.times.length - 1] : 0;
            state.subId = msg.subscription && msg.subscription.id || null;
            state.loaded = true;
            $('refetch').disabled = false;
            if (!state.digits.length) { setStatus('err', 'No data'); showError('No ticks returned for this market.'); }
            else setStatus('live', 'Live');
            return queueRender();
        }
        var t = E.parseTick(msg);
        if (t && state.loaded && state.subId && t.subscriptionId === state.subId) {
            if (t.epoch && t.epoch < state.lastEpoch) return;
            var pip = t.pipSize != null ? t.pipSize : state.pip;
            var d = E.lastDigit(t.price, pip);
            if (d === null) return;
            state.digits.push(d);
            var cap = C.maxTicksPerRequest;
            if (state.digits.length > cap + 500) state.digits = state.digits.slice(-cap);
            state.price = t.price; state.lastEpoch = t.epoch || state.lastEpoch; state.pip = pip;
            queueRender(true);
        }
    }

    function queueRender(isNew) {
        state.isNew = !!isNew;
        if (state.renderQueued) return;
        state.renderQueued = true;
        requestAnimationFrame(function () { state.renderQueued = false; render(); });
    }

    var pct = function (x) { return x.toFixed(1) + '%'; };
    var cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : '–'; };

    function render() {
        var n = Number($('window').value), barrier = Number($('barrier').value), has = state.digits.length > 0;
        var dist = E.distribution(state.digits, n), eo = E.evenOdd(state.digits, n), ou = E.overUnder(state.digits, barrier, n);

        $('s-total').textContent = has ? state.digits.length : '–';
        $('s-price').textContent = state.price != null ? Number(state.price).toFixed(state.pip) : '–';
        $('s-last').textContent = dist.latest != null ? dist.latest : '–';
        $('s-hot').textContent = dist.hottest != null ? dist.hottest + ' (' + pct(dist.pct[dist.hottest]) + ')' : '–';
        $('s-cold').textContent = dist.coldest != null ? dist.coldest + ' (' + pct(dist.pct[dist.coldest]) + ')' : '–';
        $('dist-n').textContent = has ? '· last ' + dist.total + ' ticks' : '';

        var bars = $('bars'); bars.innerHTML = '';
        if (!has) { bars.className = 'empty'; bars.textContent = state.loaded ? 'No data.' : 'Loading…'; }
        else {
            bars.className = 'bars';
            var max = Math.max.apply(null, dist.pct) || 1;
            for (var i = 0; i < 10; i++) {
                var col = document.createElement('div');
                col.className = 'bar-col' + (i === dist.hottest ? ' hot' : '') + (i === dist.coldest ? ' cold' : '') + (i === dist.latest ? ' last' : '');
                col.innerHTML = '<span class="bar-pct">' + pct(dist.pct[i]) + '</span><div class="bar-fill" style="height:' + Math.max(1, (dist.pct[i] / max) * 150) + 'px"></div><span class="bar-lbl">' + i + '</span>';
                bars.appendChild(col);
            }
        }

        $('eo-even').style.width = eo.evenPct + '%'; $('eo-odd').style.width = eo.oddPct + '%';
        $('eo-even-n').textContent = has ? eo.even : '–'; $('eo-odd-n').textContent = has ? eo.odd : '–';
        $('eo-even-p').textContent = has ? pct(eo.evenPct) : ''; $('eo-odd-p').textContent = has ? pct(eo.oddPct) : '';
        $('eo-cur').textContent = has ? cap(eo.currentStreak.type) + ' × ' + eo.currentStreak.length : '–';
        $('eo-me').textContent = has ? eo.maxEvenStreak : '–'; $('eo-mo').textContent = has ? eo.maxOddStreak : '–';

        $('ou-title').textContent = 'barrier ' + barrier + ' · over: digit > ' + barrier + ', under: digit < ' + barrier;
        $('ou-under').style.width = ou.underPct + '%'; $('ou-eq').style.width = ou.equalPct + '%'; $('ou-over').style.width = ou.overPct + '%';
        $('ou-under-n').textContent = has ? ou.under : '–'; $('ou-eq-n').textContent = has ? ou.equal : '–'; $('ou-over-n').textContent = has ? ou.over : '–';
        $('ou-under-p').textContent = has ? pct(ou.underPct) : ''; $('ou-eq-p').textContent = has ? pct(ou.equalPct) : ''; $('ou-over-p').textContent = has ? pct(ou.overPct) : '';
        $('ou-exp').textContent = 'Under ' + ou.theoreticalUnderPct + '% · Equal 10% · Over ' + ou.theoreticalOverPct + '%';
        $('ou-cur').textContent = has && ou.currentStreak.type ? cap(ou.currentStreak.type) + ' × ' + ou.currentStreak.length : '–';
        $('ou-max').textContent = has ? ou.maxOverStreak + ' / ' + ou.maxUnderStreak : '–';

        scheduleAI(false);

        var feed = $('feed'); feed.innerHTML = '';
        var last = state.digits.slice(-C.feedLength);
        if (!last.length) { feed.innerHTML = '<div class="empty">Waiting for ticks…</div>'; }
        last.forEach(function (d, idx) {
            var s = document.createElement('span');
            s.className = 'dg ' + (d % 2 === 0 ? 'e' : 'o') + (state.isNew && idx === last.length - 1 ? ' new' : '');
            s.textContent = d; feed.appendChild(s);
        });
    }

    // ---------- AI signal panel ----------
    var ai = { key: '', t: 0, timer: null };
    var f1 = function (x) { return (x * 100).toFixed(1) + '%'; };
    var pp = function (x) { return (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + ' pts'; };
    var pv = function (p) { return p < 0.0001 ? '< 0.0001' : p.toFixed(p < 0.01 ? 4 : 2); };

    function scheduleAI(force) {
        var rtp = Math.min(1, Math.max(0.8, (Number($('rtp').value) || 97.5) / 100));
        var key = state.digits.length + '|' + rtp + '|' + $('barrier').value;
        if (!force && key === ai.key) return;
        var wait = ai.t + 500 - Date.now();
        if (!force && wait > 0) { if (!ai.timer) ai.timer = setTimeout(function () { ai.timer = null; scheduleAI(true); }, wait); return; }
        ai.key = key; ai.t = Date.now();
        renderAI(rtp);
    }

    function renderAI(rtp) {
        var barrier = Number($('barrier').value), box = $('ai-verdict');
        var r = E.analyze(state.digits, { rtp: rtp, barrier: barrier });
        var focus = ['Even', 'Odd', 'Over ' + barrier, 'Under ' + barrier];
        var byId = {}; r.candidates.forEach(function (c) { byId[c.id] = c; });

        // verdict
        var head, sub, cls;
        if (!r.enough) { cls = 'wait'; head = 'Need more data'; sub = 'At least ' + r.minTicks + ' ticks are needed to judge (loaded: ' + r.n + '). Raise “History to fetch”.'; }
        else if (!r.edgeDetected) { cls = 'none'; head = 'NO EDGE — these digits behave like random noise';
            sub = 'No pattern beats chance. Any lean in the numbers below is noise, and trading at the payout loses money on average. Wait or pick another market.'; }
        else if (!r.signal) { cls = 'wait'; head = 'Pattern found (' + r.strength + '), but no trade clears breakeven';
            sub = (r.findings.map(function (f) { return f.label; }).join(', ') || 'Out-of-sample score beats chance') + '. Nothing is above the payout breakeven yet.'; }
        else { cls = r.strength; var c = r.signal;
            head = 'SIGNAL (' + r.strength + '): ' + c.id + ' — P ' + f1(c.p) + ' vs breakeven ' + f1(c.breakeven);
            sub = 'Edge ' + pp(c.edge) + ', expected ' + (c.ev * 100).toFixed(1) + '% per $1 staked. Based on: ' +
                  (r.findings.map(function (f) { return f.label; }).join(', ') || 'out-of-sample prediction score') + '. Patterns can fade — stake small and re-check.'; }
        box.className = 'verdict ' + cls; box.querySelector('b').textContent = head; box.querySelector('span').textContent = sub;

        // table
        var tb = $('ai-table').querySelector('tbody'); tb.innerHTML = '';
        focus.forEach(function (id) {
            var c = byId[id]; if (!c) return;
            var tr = document.createElement('tr'); if (r.signal && r.signal.id === id) tr.className = 'sig';
            var cl = c.edge > 0 ? 'pos' : 'neg';
            tr.innerHTML = '<td>' + id + '</td><td>' + f1(c.p) + '</td><td>' + f1(c.fair) + '</td><td>' + f1(c.breakeven) +
                '</td><td class="' + cl + '">' + pp(c.edge) + '</td><td class="' + cl + '">' + (c.ev * 100).toFixed(1) + '%</td>';
            tb.appendChild(tr);
        });

        // next-digit bars
        var bars = $('ai-digits'); bars.innerHTML = '';
        var max = Math.max(0.2, Math.max.apply(null, r.walk.next));
        r.walk.next.forEach(function (p, i) {
            var col = document.createElement('div'); col.className = 'bar-col';
            col.innerHTML = '<span class="bar-pct">' + (p * 100).toFixed(1) + '%</span><div class="bar-fill" style="height:' + Math.max(1, (p / max) * 70) + 'px"></div><span class="bar-lbl">' + i + '</span>';
            bars.appendChild(col);
        });

        // randomness tests
        var T = r.tests, flagged = {}; (r.findings || []).forEach(function (f) { flagged[f.key] = true; });
        var rows = [
            ['parity', 'Even / odd balance', T.parity && (f1(T.parity.evenPct / 100) + ' even'), T.parity],
            ['uniformity', 'Digit frequencies even?', null, T.uniformity],
            ['runs', 'Even / odd streak pattern', null, T.runs],
            ['serial', 'Next digit depends on previous?', T.serial ? null : 'needs 800+ ticks', T.serial],
            ['autocorr', 'Digit-to-digit correlation', T.autocorr && ('r = ' + T.autocorr.r.toFixed(3)), T.autocorr]
        ];
        var ul = $('ai-tests'); ul.innerHTML = '';
        rows.forEach(function (row) {
            var li = document.createElement('li'), t = row[3], note = row[2] ? row[2] + ' · ' : '';
            if (!t) { li.innerHTML = '<span>' + row[1] + '</span><b>' + (row[2] || 'n/a') + '</b>'; }
            else if (flagged[row[0]]) { li.className = 'flag'; li.innerHTML = '<span>' + row[1] + '</span><b>' + note + 'p = ' + pv(t.p) + ' — significant, repeats in both halves</b>'; }
            else if (t.p < 0.01) { li.className = 'flag'; li.innerHTML = '<span>' + row[1] + '</span><b>' + note + 'p = ' + pv(t.p) + ' — unusual, not confirmed</b>'; }
            else { li.className = 'ok'; li.innerHTML = '<span>' + row[1] + '</span><b>' + note + 'p = ' + pv(t.p) + ' — looks random</b>'; }
            ul.appendChild(li);
        });

        // walk-forward self-test
        var w = r.walk, wk = $('ai-walk'), z = w.gain.z;
        var simRows = w.bets.map(function (b) {
            return b.placed ? b.id + ': ' + b.placed + ' trades, ' + f1(b.won / b.placed) + ' won, ' + (b.pnl / b.placed >= 0 ? '+' : '') + (b.pnl / b.placed * 100).toFixed(1) + '% per trade'
                            : b.id + ': never cleared breakeven';
        });
        wk.innerHTML =
            '<div><span>Out-of-sample score vs chance</span><strong>z = ' + z.toFixed(2) + '</strong><span>' + (z >= r.zThreshold ? 'beats chance' : 'no better than chance') + ' (needs z ≥ ' + r.zThreshold + ')</span></div>' +
            '<div><span>Even/odd calls on unseen ticks</span><strong>' + (w.evenOdd.n ? w.evenOdd.hits + ' / ' + w.evenOdd.n + ' = ' + f1(w.evenOdd.acc) : 'n/a') + '</strong><span>chance is 50% · z = ' + w.evenOdd.z.toFixed(2) + '</span></div>' +
            '<div><span>Simulated trades on this history</span><strong style="font-size:13px;font-weight:500">' + simRows.join('<br>') + '</strong></div>';
        var ch = $('ai-weights'); ch.innerHTML = '';
        Object.keys(w.weights).forEach(function (k) { var s = document.createElement('span'); s.textContent = k + ' ' + (w.weights[k] * 100).toFixed(0) + '%'; ch.appendChild(s); });
    }

    $('market').addEventListener('change', fetchHistory);
    $('history').addEventListener('change', fetchHistory);
    $('refetch').addEventListener('click', function () { state.retries = 0; fetchHistory(); });
    $('window').addEventListener('change', render);
    $('barrier').addEventListener('change', render);
    $('rtp').addEventListener('change', function () { scheduleAI(true); });
    window.addEventListener('beforeunload', function () { if (state.subId) send({ forget: state.subId }); if (state.ws) state.ws.close(); });

    // When embedded in the app, follow the chart / bot symbol sent by the parent page.
    function setMarket(symbol) {
        if (typeof symbol !== 'string' || !/^[A-Za-z0-9_]{1,30}$/.test(symbol)) return false;
        var sel = $('market');
        if (!Array.prototype.some.call(sel.options, function (o) { return o.value === symbol; })) {
            var o = document.createElement('option'); o.value = symbol; o.textContent = symbol; sel.appendChild(o);
        }
        var changed = sel.value !== symbol;
        sel.value = symbol;
        return changed;
    }
    var started = false;
    function start() { if (started) return; started = true; connect(); }
    window.addEventListener('message', function (e) {
        if (e.origin !== window.location.origin || !e.data || e.data.type !== 'analysis:set-symbol') return;
        var changed = setMarket(e.data.symbol);
        if (!started) start(); else if (changed) fetchHistory();
    });

    render();
    if (window.parent !== window) {
        window.parent.postMessage({ type: 'analysis:ready' }, window.location.origin);
        setTimeout(start, 600); // fall back to the default market if no symbol arrives
    } else start();
})();
