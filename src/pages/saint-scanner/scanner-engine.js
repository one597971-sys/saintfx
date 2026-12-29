/* SAINT Scanner engine: watches all volatility markets and fires digit contracts.
 * Pure signal logic (evaluate) is separated from I/O (Scanner) so it can be unit tested in node. */

export const MARKETS = [
    ['R_10', 'Volatility 10'], ['R_25', 'Volatility 25'], ['R_50', 'Volatility 50'], ['R_75', 'Volatility 75'],
    ['R_100', 'Volatility 100'], ['1HZ10V', 'Volatility 10 (1s)'], ['1HZ15V', 'Volatility 15 (1s)'],
    ['1HZ25V', 'Volatility 25 (1s)'], ['1HZ30V', 'Volatility 30 (1s)'], ['1HZ50V', 'Volatility 50 (1s)'],
    ['1HZ75V', 'Volatility 75 (1s)'], ['1HZ90V', 'Volatility 90 (1s)'], ['1HZ100V', 'Volatility 100 (1s)'],
].map(([id, name]) => ({ id, name }));

/* Each contract: type, barrier, and the digits that make it LOSE (the digits we want to be scarce). */
export const CONTRACTS = {
    OVER2: { key: 'OVER2', label: 'Over 2', type: 'DIGITOVER', barrier: '2', losers: [0, 1, 2] },
    OVER1: { key: 'OVER1', label: 'Over 1', type: 'DIGITOVER', barrier: '1', losers: [0, 1] },
    UNDER7: { key: 'UNDER7', label: 'Under 7', type: 'DIGITUNDER', barrier: '7', losers: [7, 8, 9] },
    UNDER8: { key: 'UNDER8', label: 'Under 8', type: 'DIGITUNDER', barrier: '8', losers: [8, 9] },
};

export const DEFAULTS = {
    window: 30, // ticks examined
    strictness: 0.4, // losing digits may appear at most this fraction of their expected frequency
    quietTicks: 5, // none of the losing digits in the most recent N ticks
    enabled: ['OVER2', 'OVER1', 'UNDER7', 'UNDER8'],
    stake: 1,
    runsPerHit: 3, // trades taken after a good market is found
    stopBurstOnLoss: true,
    cooldownTicks: 30, // a market must collect this many fresh ticks after a burst before it can fire again
    sessionTakeProfit: 5,
    sessionStopLoss: 5,
    maxTrades: 60,
    parityFilter: false, // Over only when odd digits dominate the last N ticks, Under only when even digits dominate
    parityTicks: 5,
    switchMarket: true, // after a run of trades, do not trade the same market again until another market has been traded
    martingale: false,
    martingaleMode: 'split', // 'classic' or 'split' (spread the recovery over several winning trades)
    splitParts: 3,
    martingaleFactor: 2.1, // stake multiplier after each loss
    martingaleMaxSteps: 3, // after this many losses in a row, drop back to the base stake
    martingaleMaxStake: 10, // hard cap on any single stake
};

/**
 * Evaluate the last `window` digits of one market.
 * Returns every enabled contract with its stats; `best` is the qualifying one with the scarcest losing digits.
 */
export function evaluate(digits, cfg = DEFAULTS) {
    const w = cfg.window;
    if (!digits || digits.length < w) return { ready: false, signals: [], best: null, counts: null };
    const win = digits.slice(-w);
    const counts = new Array(10).fill(0);
    win.forEach(d => counts[d]++);
    const recent = win.slice(-cfg.quietTicks);
    const pt = win.slice(-cfg.parityTicks);
    const odd = pt.filter(d => d % 2 === 1).length;
    const oddMajor = odd * 2 > pt.length;
    const evenMajor = odd * 2 < pt.length;
    const signals = cfg.enabled.map(key => {
        const c = CONTRACTS[key];
        const lost = c.losers.reduce((s, d) => s + counts[d], 0);
        const expected = (w * c.losers.length) / 10;
        const ratio = lost / expected; // 1.0 = normal frequency
        const quiet = !recent.some(d => c.losers.includes(d));
        const parityOk = !cfg.parityFilter || (c.type === 'DIGITOVER' ? oddMajor : evenMajor);
        const ok = lost <= Math.floor(expected * cfg.strictness) && quiet && parityOk;
        return { key, label: c.label, lost, expected, ratio, quiet, ok };
    });
    const good = signals.filter(s => s.ok).sort((a, b) => a.ratio - b.ratio);
    return { ready: true, signals, best: good[0] || null, counts };
}

export function lastDigit(quote, pip) {
    const s = Number(quote).toFixed(pip);
    return Number(s[s.length - 1]);
}

const WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

export class Scanner {
    /**
     * @param {object} opts { cfg, getApi: () => api_base, getAccount: () => ({currency, loginid}), onUpdate, onLog }
     */
    constructor(opts) {
        this.cfg = { ...DEFAULTS, ...(opts.cfg || {}) };
        this.getApi = opts.getApi;
        this.getAccount = opts.getAccount;
        this.onUpdate = opts.onUpdate || (() => {});
        this.onLog = opts.onLog || (() => {});
        this.state = {};
        MARKETS.forEach(m => (this.state[m.id] = { id: m.id, name: m.name, digits: [], pip: 2, fresh: 0, status: 'waiting', blocked: false }));
        this.stats = { trades: 0, wins: 0, losses: 0, pnl: 0, running: false, busy: false, burst: null, stopReason: '' };
        this.ws = null;
        this.timer = null;
        this.stopped = true;
        this.lastEmit = 0;
        this.lossStep = 0;
        this.curStake = this.cfg.stake;
        this.owed = 0;
        this.partsLeft = 0;
        this.ratio = 0.4; // profit per 1 staked on a win; learned from real results
    }

    log(msg, level = 'info') {
        this.onLog({ t: new Date().toLocaleTimeString(), msg, level });
    }

    start() {
        this.stopped = false;
        this.stats.running = true;
        this.stats.stopReason = '';
        this.connect();
        this.emit(true);
    }

    stop(reason = 'Stopped by you') {
        this.stopped = true;
        this.stats.running = false;
        this.stats.stopReason = reason;
        this.log(reason, 'warn');
        clearTimeout(this.timer);
        try { this.ws && this.ws.close(); } catch (e) { /* ignore */ }
        this.ws = null;
        this.emit(true);
    }

    connect() {
        if (this.stopped) return;
        const ws = new WebSocket(WS_URL);
        this.ws = ws;
        ws.onopen = () => {
            this.log('Connected to market data. Scanning ' + MARKETS.length + ' markets.');
            MARKETS.forEach(m => {
                ws.send(JSON.stringify({ ticks_history: m.id, count: this.cfg.window, end: 'latest', style: 'ticks', subscribe: 1 }));
            });
        };
        ws.onmessage = ev => {
            let d;
            try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (d.error) { return; }
            if (d.msg_type === 'history' && d.echo_req && d.echo_req.ticks_history) {
                const st = this.state[d.echo_req.ticks_history];
                if (!st) return;
                st.pip = d.pip_size != null ? d.pip_size : st.pip;
                st.digits = (d.history.prices || []).map(p => lastDigit(p, st.pip)).slice(-this.cfg.window);
                st.fresh = this.cfg.cooldownTicks;
                this.afterTick(st);
            } else if (d.msg_type === 'tick' && d.tick) {
                const st = this.state[d.tick.symbol];
                if (!st) return;
                if (d.tick.pip_size != null) st.pip = d.tick.pip_size;
                st.digits.push(lastDigit(d.tick.quote, st.pip));
                if (st.digits.length > this.cfg.window) st.digits.shift();
                st.fresh++;
                this.afterTick(st);
            }
        };
        ws.onclose = () => {
            if (this.stopped) return;
            this.log('Market data connection dropped. Reconnecting...', 'warn');
            this.timer = setTimeout(() => this.connect(), 1500);
        };
        ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
    }

    afterTick(st) {
        const ev = evaluate(st.digits, this.cfg);
        st.ev = ev;
        if (!ev.ready) st.status = 'collecting ticks';
        else if (st.blocked) st.status = 'unavailable';
        else if (st.fresh < this.cfg.cooldownTicks) st.status = 'cooling down';
        else st.status = ev.best ? 'SIGNAL ' + ev.best.label : 'watching';
        const repeat = this.cfg.switchMarket && this.lastTraded === st.id;
        if (repeat && ev.best) st.status = 'switching market';
        if (ev.ready && ev.best && !repeat && !st.blocked && st.fresh >= this.cfg.cooldownTicks && !this.stats.busy && !this.stopped) {
            this.fire(st, ev.best);
        }
        this.emit(false);
    }

    emit(force) {
        const now = Date.now();
        if (!force && now - this.lastEmit < 250) return;
        this.lastEmit = now;
        this.onUpdate({ markets: Object.values(this.state).map(s => ({ ...s, digits: s.digits.slice(-30) })), stats: { ...this.stats } });
    }

    limitReached() {
        const s = this.stats, c = this.cfg;
        if (s.pnl >= c.sessionTakeProfit) return 'Session take-profit reached (' + s.pnl.toFixed(2) + ')';
        if (s.pnl <= -c.sessionStopLoss) return 'Session stop-loss reached (' + s.pnl.toFixed(2) + ')';
        if (s.trades >= c.maxTrades) return 'Max trades reached (' + s.trades + ')';
        return '';
    }

    async fire(st, sig) {
        this.stats.busy = true;
        const c = CONTRACTS[sig.key];
        const runs = Math.max(1, Math.floor(this.cfg.runsPerHit));
        this.log('GOOD MARKET: ' + st.name + ' - ' + sig.label + ' (losing digits ' + sig.lost + ' of expected ' + sig.expected.toFixed(1) + '). Taking ' + runs + ' run(s).', 'good');
        this.stats.burst = { market: st.name, label: sig.label, done: 0, of: runs };
        this.emit(true);
        for (let i = 0; i < runs && !this.stopped; i++) {
            const lim = this.limitReached();
            if (lim) { this.stop(lim); break; }
            const res = await this.trade(st, c);
            if (res === 'blocked') { st.blocked = true; break; }
            if (res === 'error') break;
            this.stats.burst.done = i + 1;
            if (res === 'loss' && this.cfg.stopBurstOnLoss) {
                this.log('Loss - ending this burst, back to scanning.', 'warn');
                break;
            }
        }
        st.fresh = 0; // must collect fresh ticks before this market can fire again
        this.lastTraded = st.id; // with 'switch market' on, another market must trade before this one again
        this.stats.burst = null;
        this.stats.busy = false;
        const lim = this.limitReached();
        if (lim && !this.stopped) this.stop(lim);
        this.emit(true);
    }

    nextStake(win, profit) {
        const c = this.cfg;
        if (!c.martingale) { this.lossStep = 0; this.curStake = c.stake; return; }
        if (c.martingaleMode === 'split') {
            if (win && profit > 0 && this.curStake > 0) this.ratio = Math.min(1.5, Math.max(0.1, profit / this.curStake));
            this.owed = Math.max(0, this.owed - profit);
            if (this.owed < 0.005) {
                if (this.lossStep > 0) this.log('Loss recovered - back to base stake.', 'good');
                this.owed = 0; this.partsLeft = 0; this.lossStep = 0; this.curStake = c.stake;
                return;
            }
            if (!win || this.partsLeft === 0) this.partsLeft = Math.max(1, Math.floor(c.splitParts));
            else this.partsLeft = Math.max(1, this.partsLeft - 1);
            this.lossStep++;
            let stake = Math.ceil((this.owed / this.partsLeft / this.ratio) * 100) / 100;
            stake = Math.max(c.stake, stake);
            if (stake > c.martingaleMaxStake) { stake = c.martingaleMaxStake; this.log('Recovery stake capped at ' + stake + '.', 'warn'); }
            this.curStake = stake;
            this.log('Recovering ' + this.owed.toFixed(2) + ' in ' + this.partsLeft + ' part(s): next stake ' + stake.toFixed(2) + '.', 'warn');
            return;
        }
        if (win) { this.lossStep = 0; this.curStake = c.stake; return; }
        this.lossStep++;
        if (this.lossStep > c.martingaleMaxSteps) {
            this.log('Martingale limit (' + c.martingaleMaxSteps + ' losses in a row) - back to base stake.', 'warn');
            this.lossStep = 0; this.curStake = c.stake; return;
        }
        this.curStake = Math.min(c.martingaleMaxStake, Math.round(c.stake * Math.pow(c.martingaleFactor, this.lossStep) * 100) / 100);
    }

    async trade(st, c) {
        const api = this.getApi();
        const acc = this.getAccount();
        if (!api || !api.api || !api.is_authorized) {
            this.stop('Not logged in. Log in (Demo account recommended) and start again.');
            return 'error';
        }
        const stake = this.curStake;
        const req = {
            buy: '1',
            price: stake,
            parameters: {
                amount: stake, basis: 'stake', contract_type: c.type, currency: acc.currency || 'USD',
                duration: 1, duration_unit: 't', underlying_symbol: st.id, barrier: c.barrier,
            },
        };
        let buy;
        try {
            const r = await api.api.send(req);
            if (r && r.error) throw r.error;
            buy = r.buy;
        } catch (e) {
            const msg = (e && (e.message || e.code)) || 'unknown error';
            this.log('Buy failed on ' + st.name + ': ' + msg, 'error');
            if (e && (e.code === 'MarketIsClosed' || e.code === 'ContractBuyValidationError' || e.code === 'OfferingsValidationError')) return 'blocked';
            return 'error';
        }
        this.stats.trades++;
        this.log('Bought ' + c.label + ' on ' + st.name + ' (stake ' + stake + (this.lossStep ? ', martingale step ' + this.lossStep : '') + ')');
        for (let k = 0; k < 20; k++) {
            await new Promise(r => setTimeout(r, k === 0 ? 900 : 500));
            try {
                const r = await api.api.send({ proposal_open_contract: 1, contract_id: buy.contract_id });
                const poc = r && r.proposal_open_contract;
                if (poc && (poc.is_sold || poc.status === 'won' || poc.status === 'lost')) {
                    const profit = Number(poc.profit);
                    this.stats.pnl += profit;
                    const win = profit > 0;
                    if (win) this.stats.wins++; else this.stats.losses++;
                    this.log((win ? 'WIN +' : 'LOSS ') + profit.toFixed(2) + ' on ' + st.name + ' | session ' + this.stats.pnl.toFixed(2), win ? 'good' : 'error');
                    this.nextStake(win, profit);
                    this.emit(true);
                    return win ? 'win' : 'loss';
                }
            } catch (e) { /* retry */ }
        }
        this.log('Could not confirm the result of the last contract. Check Transactions.', 'warn');
        return 'error';
    }
}
