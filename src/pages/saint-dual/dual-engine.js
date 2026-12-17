/* SAINT Dual: buys Digit Over 5 and Digit Under 4 on the same market at the same moment, same stake.
 * Over 5 wins on 6,7,8,9. Under 4 wins on 0,1,2,3. Digits 4 and 5 lose both. */

export const DUAL_DEFAULTS = {
    symbol: '1HZ100V',
    stake: 1,
    maxRuns: 100,
    sessionTakeProfit: 5,
    sessionStopLoss: 10,
    martingale: false,
    martingaleFactor: 2.1, // multiplies the stake of BOTH legs after a net-losing run
    martingaleMaxSteps: 3,
    martingaleMaxStake: 10,
};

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
    }

    log(msg, level = 'info') { this.onLog({ t: new Date().toLocaleTimeString(), msg, level }); }
    emit() { this.onUpdate({ ...this.stats, stake: this.curStake, step: this.step }); }

    start() {
        this.stopped = false;
        this.stats.running = true;
        this.stats.stopReason = '';
        this.log('Started on ' + this.cfg.symbol + '. Each run buys Over 5 + Under 4, stake ' + this.cfg.stake + ' each.');
        this.emit();
        this.loop();
    }

    stop(reason = 'Stopped by you') {
        if (!this.stopped) this.log(reason, 'warn');
        this.stopped = true;
        this.stats.running = false;
        this.stats.stopReason = reason;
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
                duration: 1, duration_unit: 't', underlying_symbol: this.cfg.symbol, barrier: barrier,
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

    nextStake(netWin) {
        const c = this.cfg;
        if (!c.martingale || netWin) { this.step = 0; this.curStake = c.stake; return; }
        this.step++;
        if (this.step > c.martingaleMaxSteps) {
            this.log('Martingale limit reached - back to base stake.', 'warn');
            this.step = 0; this.curStake = c.stake; return;
        }
        this.curStake = Math.min(c.martingaleMaxStake, Math.round(c.stake * Math.pow(c.martingaleFactor, this.step) * 100) / 100);
    }

    async loop() {
        while (!this.stopped) {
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
            this.log((netWin ? 'WIN ' : 'LOSS ') + (net >= 0 ? '+' : '') + net.toFixed(2) + ' (Over 5 ' + po.toFixed(2) + ', Under 4 ' + pu.toFixed(2) + ') | session ' + this.stats.pnl.toFixed(2), netWin ? 'good' : 'error');
            this.nextStake(netWin);
            this.emit();
        }
        this.emit();
    }
}
