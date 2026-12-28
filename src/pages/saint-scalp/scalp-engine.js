/* SAINT Scalp: multiplier scalping on non-volatility markets (forex, metals, crypto, stock indices).
 * Signal = EMA 5/13 cross in the direction of EMA 50 on closed 1-minute candles.
 * Every trade carries a server-side take profit of exactly 50% of the stake, plus a stop loss. */

/* pip = price size of one pip (forex 0.0001, JPY pairs 0.01); for gold/silver/crypto/indices one "pip" is the unit below. */
export const SCALP_MARKETS = [
    ['frxEURUSD', 'EUR/USD', 0.0001], ['frxGBPUSD', 'GBP/USD', 0.0001], ['frxUSDJPY', 'USD/JPY', 0.01],
    ['frxAUDUSD', 'AUD/USD', 0.0001], ['frxUSDCAD', 'USD/CAD', 0.0001], ['frxEURJPY', 'EUR/JPY', 0.01],
    ['frxGBPJPY', 'GBP/JPY', 0.01], ['frxXAUUSD', 'Gold / USD', 0.1], ['frxXAGUSD', 'Silver / USD', 0.01],
    ['cryBTCUSD', 'Bitcoin / USD', 1], ['cryETHUSD', 'Ethereum / USD', 0.1],
    ['OTC_SPC', 'US 500', 1], ['OTC_NDX', 'US Tech 100', 1], ['OTC_DJI', 'Wall Street 30', 1],
].map(([id, name, pip]) => ({ id, name, pip }));

export const SCALP_DEFAULTS = {
    symbols: ['frxEURUSD', 'frxGBPUSD', 'frxUSDJPY', 'frxXAUUSD', 'cryBTCUSD'],
    granularity: 60,
    stake: 1,
    entryMode: 'trend', // 'trend' = enter with the strongest trend, 'cross' = EMA cross signal
    targetMode: 'pips', // 'pips' or 'percent' (of stake)
    takeProfitPips: 5,
    stopLossPips: 5,
    minTrend: 1.0, // minimum trend strength (EMA20-EMA50 distance in ATRs)
    takeProfitPct: 50, // close when profit = this % of stake (default: half the stake)
    stopLossPct: 50, // stop loss as % of stake
    multiplier: 100, // nearest available multiplier is used per market
    maxHoldMinutes: 15, // force close if neither TP nor SL was hit
    cooldownCandles: 3,
    sessionTakeProfit: 5,
    sessionStopLoss: 5,
    maxTrades: 30,
    maxLossStreak: 4,
    fast: 5, slow: 13, trend: 50,
};

export function ema(values, n) {
    const k = 2 / (n + 1);
    const out = [];
    let prev;
    values.forEach((v, i) => {
        prev = i === 0 ? v : v * k + prev * (1 - k);
        out.push(prev);
    });
    return out;
}

/** Trend strength on closed closes. Returns {dir:'MULTUP'|'MULTDOWN'|null, score}. score = |EMA20-EMA50| in ATRs. */
export function trend(closes, cfg = SCALP_DEFAULTS) {
    const n = closes.length;
    if (n < 60) return { dir: null, score: 0 };
    const e20 = ema(closes, 20), e50 = ema(closes, 50);
    let atr = 0;
    for (let i = n - 14; i < n; i++) atr += Math.abs(closes[i] - closes[i - 1]);
    atr /= 14;
    if (!atr) return { dir: null, score: 0 };
    const i = n - 1;
    const strength = (e20[i] - e50[i]) / atr;
    const slope = (e20[i] - e20[i - 5]) / atr;
    const score = Math.abs(strength);
    if (strength > 0 && slope > 0 && closes[i] > e20[i]) return { dir: 'MULTUP', score };
    if (strength < 0 && slope < 0 && closes[i] < e20[i]) return { dir: 'MULTDOWN', score };
    return { dir: null, score };
}

/** closes = closed candle closes (oldest first). Signal only on the LAST closed bar. */
export function signal(closes, cfg = SCALP_DEFAULTS) {
    if (closes.length < cfg.trend + 3) return null;
    const f = ema(closes, cfg.fast), s = ema(closes, cfg.slow), t = ema(closes, cfg.trend);
    const i = closes.length - 1;
    const up = f[i - 1] <= s[i - 1] && f[i] > s[i] && closes[i] > t[i];
    const dn = f[i - 1] >= s[i - 1] && f[i] < s[i] && closes[i] < t[i];
    return up ? 'MULTUP' : dn ? 'MULTDOWN' : null;
}

const WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

export class ScalpBot {
    constructor(opts) {
        this.cfg = { ...SCALP_DEFAULTS, ...(opts.cfg || {}) };
        this.getApi = opts.getApi;
        this.getAccount = opts.getAccount;
        this.onUpdate = opts.onUpdate || (() => {});
        this.onLog = opts.onLog || (() => {});
        this.m = {};
        this.cfg.symbols.forEach(id => {
            const meta = SCALP_MARKETS.find(x => x.id === id);
            this.m[id] = { id, name: meta ? meta.name : id, closes: [], formingOpen: null, last: null, mults: null, multiplier: null, status: 'loading', cooldown: 0, blocked: false };
        });
        this.stats = { trades: 0, wins: 0, losses: 0, pnl: 0, streak: 0, running: false, busy: false, open: null, stopReason: '' };
        this.stopped = true;
        this.ws = null;
        this.lastEmit = 0;
    }

    log(msg, level = 'info') { this.onLog({ t: new Date().toLocaleTimeString(), msg, level }); }
    emit(force) {
        const now = Date.now();
        if (!force && now - this.lastEmit < 300) return;
        this.lastEmit = now;
        this.onUpdate({ stats: { ...this.stats }, markets: Object.values(this.m).map(x => ({ id: x.id, name: x.name, last: x.last, status: x.status, multiplier: x.multiplier, bars: x.closes.length })) });
    }

    start() {
        this.stopped = false;
        this.stats.running = true;
        this.stats.stopReason = '';
        this.log('Scalp started (' + this.cfg.entryMode + ' mode, target in ' + this.cfg.targetMode + ') on ' + this.cfg.symbols.length + ' market(s). Take profit = ' + this.cfg.takeProfitPct + '% of stake.');
        this.connect();
        this.emit(true);
    }

    stop(reason = 'Stopped by you') {
        if (!this.stopped) this.log(reason, 'warn');
        this.stopped = true;
        this.stats.running = false;
        this.stats.stopReason = reason;
        clearTimeout(this.scanTimer);
        try { this.ws && this.ws.close(); } catch (e) { /* ignore */ }
        this.ws = null;
        this.emit(true);
    }

    limit() {
        const s = this.stats, c = this.cfg;
        if (s.pnl >= c.sessionTakeProfit) return 'Session take profit reached (' + s.pnl.toFixed(2) + ')';
        if (s.pnl <= -c.sessionStopLoss) return 'Session stop loss reached (' + s.pnl.toFixed(2) + ')';
        if (s.trades >= c.maxTrades) return 'Max trades reached (' + s.trades + ')';
        if (s.streak >= c.maxLossStreak) return 'Stopped after ' + s.streak + ' losses in a row';
        return '';
    }

    connect() {
        if (this.stopped) return;
        const ws = new WebSocket(WS_URL);
        this.ws = ws;
        ws.onopen = () => {
            this.cfg.symbols.forEach(id => {
                ws.send(JSON.stringify({ contracts_for: id, product_type: 'basic', req_id: 0, passthrough: { sym: id } }));
                ws.send(JSON.stringify({ ticks_history: id, style: 'candles', granularity: this.cfg.granularity, count: 150, end: 'latest', subscribe: 1 }));
            });
        };
        ws.onmessage = ev => {
            let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (d.msg_type === 'contracts_for') {
                const sym = d.passthrough && d.passthrough.sym; const st = this.m[sym]; if (!st) return;
                if (d.error) { st.status = 'not offered'; st.blocked = true; return; }
                const mu = (d.contracts_for.available || []).find(c => c.contract_type === 'MULTUP');
                if (!mu || !mu.multiplier_range) { st.status = 'no multipliers'; st.blocked = true; this.log(st.name + ': multipliers not offered, skipped.', 'warn'); return; }
                st.mults = mu.multiplier_range;
                st.multiplier = st.mults.reduce((b, x) => (Math.abs(x - this.cfg.multiplier) < Math.abs(b - this.cfg.multiplier) ? x : b), st.mults[0]);
                return;
            }
            if (d.error) return;
            if (d.msg_type === 'candles' && d.echo_req) {
                const st = this.m[d.echo_req.ticks_history]; if (!st) return;
                const c = d.candles || [];
                st.closes = c.slice(0, -1).map(x => Number(x.close));
                st.formingOpen = c.length ? c[c.length - 1].epoch : null;
                st.last = c.length ? Number(c[c.length - 1].close) : null;
                if (!st.blocked) st.status = 'watching';
            } else if (d.msg_type === 'ohlc' && d.ohlc) {
                const st = this.m[d.ohlc.symbol]; if (!st) return;
                const o = d.ohlc; st.last = Number(o.close);
                const open = Number(o.open_time);
                if (st.formingOpen != null && open !== st.formingOpen) {
                    // previous candle just closed; its final close is the last close we saw
                    st.closes.push(st.prevClose != null ? st.prevClose : Number(o.open));
                    if (st.closes.length > 300) st.closes.shift();
                    st.formingOpen = open;
                    this.onBar(st);
                }
                if (st.formingOpen == null) st.formingOpen = open;
                st.prevClose = Number(o.close);
            }
            this.emit(false);
        };
        ws.onclose = () => { if (!this.stopped) { this.log('Market data dropped. Reconnecting...', 'warn'); setTimeout(() => this.connect(), 1500); } };
        ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
    }

    onBar(st) {
        if (st.cooldown > 0) st.cooldown--;
        if (this.cfg.entryMode === 'trend') {
            clearTimeout(this.scanTimer);
            this.scanTimer = setTimeout(() => this.scanTrend(), 1500); // let all markets finish their candle, then rank
            return;
        }
        if (st.blocked || this.stats.busy || this.stopped || st.cooldown > 0 || !st.multiplier) return;
        const sig = signal(st.closes, this.cfg);
        st.status = sig ? 'SIGNAL ' + (sig === 'MULTUP' ? 'BUY' : 'SELL') : 'watching';
        if (sig) this.trade(st, sig);
    }

    scanTrend() {
        let best = null;
        Object.values(this.m).forEach(st => {
            if (st.blocked || !st.multiplier) return;
            const t = trend(st.closes, this.cfg);
            st.trend = t;
            st.status = t.dir ? (t.dir === 'MULTUP' ? 'uptrend ' : 'downtrend ') + t.score.toFixed(1) : 'no trend ' + t.score.toFixed(1);
            if (t.dir && t.score >= this.cfg.minTrend && st.cooldown <= 0 && (!best || t.score > best.t.score)) best = { st, t };
        });
        this.emit(true);
        if (best && !this.stats.busy && !this.stopped) {
            best.st.status = 'SIGNAL ' + (best.t.dir === 'MULTUP' ? 'BUY' : 'SELL');
            this.trade(best.st, best.t.dir);
        }
    }

    async trade(st, type) {
        const lim = this.limit();
        if (lim) { this.stop(lim); return; }
        const api = this.getApi(), acc = this.getAccount();
        if (!api || !api.api || !api.is_authorized) { this.stop('Not logged in.'); return; }
        this.stats.busy = true;
        const c = this.cfg;
        let tp, sl;
        if (c.targetMode === 'pips') {
            const meta = SCALP_MARKETS.find(x => x.id === st.id);
            const price = st.last;
            const toAmt = pips => Math.round(c.stake * st.multiplier * (pips * meta.pip / price) * 100) / 100;
            tp = toAmt(c.takeProfitPips);
            sl = Math.min(c.stake, toAmt(c.stopLossPips));
            if (tp < 0.01 || sl < 0.01) {
                this.log('Pip target too small for a ' + c.stake + ' stake at x' + st.multiplier + ' (take profit ' + tp + '). Raise pips, stake or multiplier.', 'error');
                this.stats.busy = false; st.cooldown = c.cooldownCandles; return;
            }
        } else {
            tp = Math.round(c.stake * c.takeProfitPct) / 100;
            sl = Math.round(c.stake * c.stopLossPct) / 100;
        }
        const req = {
            buy: '1', price: c.stake,
            parameters: {
                amount: c.stake, basis: 'stake', contract_type: type, currency: acc.currency || 'USD',
                multiplier: st.multiplier, underlying_symbol: st.id,
                limit_order: { take_profit: tp, stop_loss: sl },
            },
        };
        this.log('SIGNAL ' + (type === 'MULTUP' ? 'BUY' : 'SELL') + ' on ' + st.name + ' (x' + st.multiplier + '). Take profit +' + tp + (c.targetMode === 'pips' ? ' (' + c.takeProfitPips + ' pips)' : '') + ', stop loss -' + sl + '.', 'good');
        let buy;
        try {
            const r = await api.api.send(req);
            if (r && r.error) throw r.error;
            buy = r.buy;
        } catch (e) {
            const msg = (e && (e.message || e.code)) || 'unknown error';
            this.log('Buy failed on ' + st.name + ': ' + msg, 'error');
            if (e && /closed|suspended|offering|not available/i.test(String(msg) + String(e.code))) st.blocked = true;
            this.stats.busy = false;
            return;
        }
        this.stats.trades++;
        this.stats.open = st.name + ' ' + (type === 'MULTUP' ? 'BUY' : 'SELL');
        this.emit(true);
        const t0 = Date.now();
        let profit = null;
        while (!this.stopped || true) {
            await new Promise(r => setTimeout(r, 1500));
            try {
                const r = await api.api.send({ proposal_open_contract: 1, contract_id: buy.contract_id });
                const p = r && r.proposal_open_contract;
                if (p && (p.is_sold || p.status === 'won' || p.status === 'lost')) { profit = Number(p.profit); break; }
                if (Date.now() - t0 > c.maxHoldMinutes * 60000 && p) {
                    this.log('Max hold time reached - closing at market.', 'warn');
                    try { await api.api.send({ sell: buy.contract_id, price: 0 }); } catch (e) { /* will be polled */ }
                }
            } catch (e) { /* retry */ }
            if (Date.now() - t0 > (c.maxHoldMinutes + 5) * 60000) break;
        }
        this.stats.open = null;
        if (profit == null) { this.stop('Could not confirm the last trade. Check Transactions.'); this.stats.busy = false; return; }
        this.stats.pnl += profit;
        if (profit > 0) { this.stats.wins++; this.stats.streak = 0; } else { this.stats.losses++; this.stats.streak++; }
        this.log((profit > 0 ? 'CLOSED +' : 'CLOSED ') + profit.toFixed(2) + ' on ' + st.name + ' | session ' + this.stats.pnl.toFixed(2), profit > 0 ? 'good' : 'error');
        st.cooldown = c.cooldownCandles;
        this.stats.busy = false;
        const lim2 = this.limit();
        if (lim2) this.stop(lim2);
        this.emit(true);
    }
}
