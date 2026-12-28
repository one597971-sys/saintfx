/* SAINT Dual: buys Digit Over 5 and Digit Under 4 on the same market at the same moment, same stake.
 * Over 5 wins on 6,7,8,9. Under 4 wins on 0,1,2,3. Digits 4 and 5 lose both. */

import { MARKETS, lastDigit } from '../saint-scanner/scanner-engine';

export const DUAL_DEFAULTS = {
    mode: 'scan', // 'scan' = watch all markets, 'single' = trade one market
    window: 30,
    strictness: 0.4, // digits 4 and 5 may appear at most this fraction of their expected count (6 in 30)
    quietTicks: 5, // no 4 or 5 in the last N ticks
    runsPerHit: 3, // runs taken after a good market is found
    cooldownTicks: 30,
    symbol: '1HZ100V',
    stake: 1,
    maxRuns: 100,
    sessionTakeProfit: 5,
    sessionStopLoss: 10,
    martingale: false,
    martingaleMode: 'split', // 'classic' = multiply after a loss, 'split' = spread the recovery over several runs
    splitParts: 3, // split martingale: recover the owed loss over this many winning runs
    martingaleFactor: 2.1, // multiplies the stake of BOTH legs after a net-losing run
    martingaleMaxSteps: 3,
    martingaleMaxStake: 10,
};

export function evaluateDual(digits, cfg) {
    if (!digits || digits.length < cfg.window) return { ready: false, ok: false, c45: null };
    const win = digits.slice(-cfg.window);
    const counts = new Array(10).fill(0);
    win.forEach(d => counts[d]++);
    const c45 = counts[4] + counts[5];
    const expected = (cfg.window * 2) / 10;
    const quiet = !win.slice(-cfg.quietTicks).some(d => d === 4 || d === 5);
    return { ready: true, c45, expected, counts, quiet, ok: c45 <= Math.floor(expected * cfg.strictness) && quiet };
}

export class DualBot {
    constructor(opts) {
        this.cfg = { ...DUAL_DEFAULTS, ...(opts.cfg || {}) };
        this.getApi = opts.getApi;
        this.getAccount = opts.getAccount;
        this.onUpdate = opts.onUpdate || (() => {});
        this.onLog = opts.onLog || (() => {});
        this.stats = { runs: 0, wins: 0, losses: 0, pnl: 0, running: false, stopReason: '', stake: this.cfg.stake, step: 0 };
        this.stopped = true;
        this.curStake = this.cfg.stake;
        this.step = 0;
        this.owed = 0; // unrecovered loss (split martingale)
        this.partsLeft = 0;
        this.netPerStake = 0.37; // net profit per 1 staked on a winning run; learned from real results
        this.symbol = this.cfg.symbol;
        this.markets = {};
        MARKETS.forEach(m => (this.markets[m.id] = { id: m.id, name: m.name, digits: [], pip: 2, fresh: 0, status: 'waiting', blocked: false }));
        this.busy = false;
        this.ws = null;
        this.lastEmit = 0;
    }

    log(msg, level = 'info') { this.onLog({ t: new Date().toLocaleTimeString(), msg, level }); }
    emit() {
        this.onUpdate({ ...this.stats, stake: this.curStake, step: this.step, owed: this.owed, markets: Object.values(this.markets).map(m => ({ ...m, digits: m.digits.slice(-10) })) });
    }

    start() {
        this.stopped = false;
        this.stats.running = true;
        this.stats.stopReason = '';
        if (this.cfg.mode === 'scan') {
            this.log('Scanning all markets for scarce 4s and 5s. Each hit = ' + this.cfg.runsPerHit + ' run(s) of Over 5 + Under 4, stake ' + this.cfg.stake + ' each.');
            this.connect();
            this.emit();
        } else {
            this.log('Started on ' + this.cfg.symbol + '. Each run buys Over 5 + Under 4, stake ' + this.cfg.stake + ' each.');
            this.emit();
            this.symbol = this.cfg.symbol;
            this.burst(this.cfg.symbol, Infinity).then(() => this.stop(this.stats.stopReason || 'Finished'));
        }
    }

    stop(reason = 'Stopped by you') {
        if (!this.stopped) this.log(reason, 'warn');
        this.stopped = true;
        this.stats.running = false;
        this.stats.stopReason = reason;
        try { this.ws && this.ws.close(); } catch (e) { /* ignore */ }
        this.ws = null;
        this.emit();
    }

    connect() {
        if (this.stopped) return;
        const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
        this.ws = ws;
        ws.onopen = () => MARKETS.forEach(m => ws.send(JSON.stringify({ ticks_history: m.id, count: this.cfg.window, end: 'latest', style: 'ticks', subscribe: 1 })));
        ws.onmessage = ev => {
            let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
            if (d.error) return;
            let st;
            if (d.msg_type === 'history' && d.echo_req && d.echo_req.ticks_history) {
                st = this.markets[d.echo_req.ticks_history]; if (!st) return;
                st.pip = d.pip_size != null ? d.pip_size : st.pip;
                st.digits = (d.history.prices || []).map(x => lastDigit(x, st.pip)).slice(-this.cfg.window);
                st.fresh = this.cfg.cooldownTicks;
            } else if (d.msg_type === 'tick' && d.tick) {
                st = this.markets[d.tick.symbol]; if (!st) return;
                if (d.tick.pip_size != null) st.pip = d.tick.pip_size;
                st.digits.push(lastDigit(d.tick.quote, st.pip));
                if (st.digits.length > this.cfg.window) st.digits.shift();
                st.fresh++;
            } else return;
            this.afterTick(st);
        };
        ws.onclose = () => { if (!this.stopped) { this.log('Market data dropped. Reconnecting...', 'warn'); setTimeout(() => this.connect(), 1500); } };
        ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
    }

    afterTick(st) {
        const ev = evaluateDual(st.digits, this.cfg);
        st.ev = ev;
        if (!ev.ready) st.status = 'collecting ticks';
        else if (st.blocked) st.status = 'unavailable';
        else if (st.fresh < this.cfg.cooldownTicks) st.status = 'cooling down';
        else st.status = ev.ok ? 'SIGNAL' : 'watching';
        if (ev.ready && ev.ok && !st.blocked && st.fresh >= this.cfg.cooldownTicks && !this.busy && !this.stopped) this.fire(st);
        const now = Date.now();
        if (now - this.lastEmit > 250) { this.lastEmit = now; this.emit(); }
    }

    async fire(st) {
        this.busy = true;
        this.symbol = st.id;
        this.log('GOOD MARKET: ' + st.name + ' - only ' + st.ev.c45 + ' fours/fives in the last ' + this.cfg.window + ' ticks (normal is ' + st.ev.expected.toFixed(0) + '). Taking ' + this.cfg.runsPerHit + ' run(s).', 'good');
        this.stats.burst = st.name;
        this.emit();
        await this.burst(st.id, Math.max(1, Math.floor(this.cfg.runsPerHit)));
        st.fresh = 0;
        this.stats.burst = null;
        this.busy = false;
        this.emit();
    }

    limit() {
        const s = this.stats, c = this.cfg;
        if (s.pnl >= c.sessionTakeProfit) return 'Take profit reached (' + s.pnl.toFixed(2) + ')';
        if (s.pnl <= -c.sessionStopLoss) return 'Stop loss reached (' + s.pnl.toFixed(2) + ')';
        if (s.runs >= c.maxRuns) return 'Max runs reached (' + s.runs + ')';
        return '';
    }

    req(type, barrier, stake) {
        const acc = this.getAccount();
        return {
            buy: '1', price: stake,
            parameters: {
                amount: stake, basis: 'stake', contract_type: type, currency: acc.currency || 'USD',
                duration: 1, duration_unit: 't', underlying_symbol: this.symbol, barrier: barrier,
            },
        };
    }

    async buy(api, type, barrier, stake) {
        try {
            const r = await api.api.send(this.req(type, barrier, stake));
            if (r && r.error) throw r.error;
            return { ok: true, id: r.buy.contract_id };
        } catch (e) {
            return { ok: false, err: (e && (e.message || e.code)) || 'unknown error' };
        }
    }

    async result(api, id) {
        for (let k = 0; k < 20; k++) {
            await new Promise(r => setTimeout(r, k === 0 ? 900 : 500));
            try {
                const r = await api.api.send({ proposal_open_contract: 1, contract_id: id });
                const p = r && r.proposal_open_contract;
                if (p && (p.is_sold || p.status === 'won' || p.status === 'lost')) return Number(p.profit);
            } catch (e) { /* retry */ }
        }
        return null;
    }

    nextStake(netWin, net) {
        const c = this.cfg;
        if (!c.martingale) { this.step = 0; this.curStake = c.stake; return; }
        if (c.martingaleMode === 'split') {
            if (netWin && net > 0 && this.curStake > 0) {
                this.netPerStake = Math.min(0.6, Math.max(0.1, net / this.curStake)); // learn the real payout
            }
            this.owed = Math.max(0, this.owed - net); // a loss (negative net) raises what is owed
            if (this.owed < 0.005) {
                if (this.step > 0) this.log('Loss recovered - back to base stake.', 'good');
                this.owed = 0; this.partsLeft = 0; this.step = 0; this.curStake = c.stake;
                return;
            }
            if (!netWin || this.partsLeft === 0) this.partsLeft = Math.max(1, Math.floor(c.splitParts));
            else this.partsLeft = Math.max(1, this.partsLeft - 1);
            this.step++;
            const portion = this.owed / this.partsLeft; // recover this much on the next winning run
            let stake = Math.ceil((portion / this.netPerStake) * 100) / 100;
            stake = Math.max(c.stake, stake);
            if (stake > c.martingaleMaxStake) { stake = c.martingaleMaxStake; this.log('Recovery stake capped at ' + stake + '.', 'warn'); }
            this.curStake = stake;
            this.log('Recovering ' + this.owed.toFixed(2) + ' in ' + this.partsLeft + ' part(s): next stake ' + stake.toFixed(2) + ' each.', 'warn');
            return;
        }
        if (netWin) { this.step = 0; this.curStake = c.stake; return; }
        this.step++;
        if (this.step > c.martingaleMaxSteps) {
            this.log('Martingale limit reached - back to base stake.', 'warn');
            this.step = 0; this.curStake = c.stake; return;
        }
        this.curStake = Math.min(c.martingaleMaxStake, Math.round(c.stake * Math.pow(c.martingaleFactor, this.step) * 100) / 100);
    }

    async burst(symbol, runs) {
        this.symbol = symbol;
        for (let i = 0; i < runs && !this.stopped; i++) {
            const lim = this.limit();
            if (lim) { this.stop(lim); break; }
            const api = this.getApi();
            if (!api || !api.api || !api.is_authorized) { this.stop('Not logged in.'); break; }
            const stake = this.curStake;
            // both contracts are sent at the same moment
            const [o, u] = await Promise.all([
                this.buy(api, 'DIGITOVER', '5', stake),
                this.buy(api, 'DIGITUNDER', '4', stake),
            ]);
            if (!o.ok || !u.ok) {
                this.log('Buy problem - Over 5: ' + (o.ok ? 'ok' : o.err) + ' | Under 4: ' + (u.ok ? 'ok' : u.err), 'error');
                const ids = [o, u].filter(x => x.ok).map(x => x.id);
                for (const id of ids) {
                    const p = await this.result(api, id);
                    if (p != null) this.stats.pnl += p;
                }
                this.stop('Stopped: one side failed to buy, so the pair was not complete.');
                break;
            }
            const [po, pu] = await Promise.all([this.result(api, o.id), this.result(api, u.id)]);
            if (po == null || pu == null) { this.stop('Could not confirm results. Check Transactions.'); break; }
            const net = po + pu;
            this.stats.runs++;
            this.stats.pnl += net;
            const netWin = net > 0;
            if (netWin) this.stats.wins++; else this.stats.losses++;
            this.log((netWin ? 'WIN ' : 'LOSS ') + symbol + ' ' + (net >= 0 ? '+' : '') + net.toFixed(2) + ' (Over 5 ' + po.toFixed(2) + ', Under 4 ' + pu.toFixed(2) + ') | session ' + this.stats.pnl.toFixed(2), netWin ? 'good' : 'error');
            this.nextStake(netWin, net);
            this.emit();
        }
    }
}
