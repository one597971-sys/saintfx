import React from 'react';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { isDemoAccount } from '@/utils/account-helpers';
import { CONTRACTS, DEFAULTS, Scanner } from './scanner-engine';
import './saint-scanner.scss';

type TLog = { t: string; msg: string; level: string };

const SaintScanner = () => {
    const [cfg, setCfg] = React.useState({ ...DEFAULTS });
    const [snap, setSnap] = React.useState<any>({ markets: [], stats: { running: false, trades: 0, wins: 0, losses: 0, pnl: 0 } });
    const [logs, setLogs] = React.useState<TLog[]>([]);
    const [realOk, setRealOk] = React.useState(false);
    const [msg, setMsg] = React.useState('');
    const scanner = React.useRef<any>(null);

    React.useEffect(() => () => scanner.current?.stop('Scanner closed'), []);

    const set = (k: string, v: any) => setCfg(c => ({ ...c, [k]: v }));
    const toggleContract = (k: string) =>
        setCfg(c => ({ ...c, enabled: c.enabled.includes(k) ? c.enabled.filter(x => x !== k) : [...c.enabled, k] }));

    const start = () => {
        setMsg('');
        const acc: any = api_base.account_info || {};
        if (!api_base.is_authorized || !acc.loginid) {
            setMsg('Log in first (a Demo account is recommended), then press Start.');
            return;
        }
        if (!isDemoAccount(acc.loginid) && !realOk) {
            setMsg('This is a REAL account. Tick the confirmation box, or switch to a Demo account.');
            return;
        }
        if (!cfg.enabled.length) {
            setMsg('Pick at least one contract.');
            return;
        }
        setLogs([]);
        scanner.current = new Scanner({
            cfg,
            getApi: () => api_base,
            getAccount: () => api_base.account_info || {},
            onUpdate: (s: any) => setSnap(s),
            onLog: (l: TLog) => setLogs(p => [l, ...p].slice(0, 80)),
        });
        scanner.current.start();
    };
    const stop = () => scanner.current?.stop();

    const running = snap.stats.running;
    const s = snap.stats;

    return (
        <section className='saint-scanner' aria-labelledby='saint-scanner-title'>
            <h2 className='saint-scanner__title' id='saint-scanner-title'>SAINT SCANNER</h2>
            <p className='saint-scanner__sub'>
                Watches all 13 volatility markets live. When the losing digits are scarce in the last {cfg.window} ticks,
                it fires at once on that market, then keeps scanning.
            </p>
            <p className='saint-scanner__warn' role='note'>
                Digits are random: a quiet stretch does not make the next digit safer. This tool changes which market you
                trade, not the odds. Use a Demo account first.
            </p>

            <div className='saint-scanner__panel'>
                <fieldset className='saint-scanner__fs' disabled={running}>
                    <legend>Contracts to scan for</legend>
                    {Object.values(CONTRACTS).map((c: any) => (
                        <label key={c.key} className='saint-scanner__chk'>
                            <input type='checkbox' checked={cfg.enabled.includes(c.key)} onChange={() => toggleContract(c.key)} />
                            {c.label}
                        </label>
                    ))}
                </fieldset>
                <div className='saint-scanner__grid'>
                    {[
                        ['stake', 'Stake', 0.35, 0.01],
                        ['runsPerHit', 'Runs after a good market is found', 1, 1],
                        ['strictness', 'Strictness (lower = rarer, stricter)', 0.1, 0.05],
                        ['quietTicks', 'Losing digits absent for last N ticks', 1, 1],
                        ['sessionTakeProfit', 'Session take profit', 0.5, 0.5],
                        ['sessionStopLoss', 'Session stop loss', 0.5, 0.5],
                        ['maxTrades', 'Max trades per session', 1, 1],
                        ...(cfg.martingale && cfg.martingaleMode === 'split'
                            ? [
                                  ['splitParts', 'Split recovery over this many winning trades', 1, 1],
                                  ['martingaleMaxStake', 'Martingale: max single stake', 0.35, 0.5],
                              ]
                            : []),
                        ...(cfg.martingale && cfg.martingaleMode === 'classic'
                            ? [
                                  ['martingaleFactor', 'Martingale: stake multiplier after a loss', 1.1, 0.1],
                                  ['martingaleMaxSteps', 'Martingale: max losses in a row', 1, 1],
                                  ['martingaleMaxStake', 'Martingale: max single stake', 0.35, 0.5],
                              ]
                            : []),
                    ].map(([k, label, min, step]: any) => (
                        <label key={k} className='saint-scanner__field'>
                            <span>{label}</span>
                            <input
                                type='number'
                                min={min}
                                step={step}
                                disabled={running}
                                value={(cfg as any)[k]}
                                onChange={e => set(k, Number(e.target.value))}
                            />
                        </label>
                    ))}
                </div>
                <label className='saint-scanner__chk'>
                    <input
                        type='checkbox'
                        disabled={running}
                        checked={cfg.stopBurstOnLoss}
                        onChange={e => set('stopBurstOnLoss', e.target.checked)}
                    />
                    End the run early if a trade loses
                </label>
                <label className='saint-scanner__chk'>
                    <input
                        type='checkbox'
                        disabled={running}
                        checked={cfg.switchMarket}
                        onChange={e => set('switchMarket', e.target.checked)}
                    />
                    Switch market after each run of trades (never trade the same market twice in a row)
                </label>
                <label className='saint-scanner__chk'>
                    <input
                        type='checkbox'
                        disabled={running}
                        checked={cfg.parityFilter}
                        onChange={e => set('parityFilter', e.target.checked)}
                    />
                    Odd/even filter: Over only when odd digits dominate the last {cfg.parityTicks} ticks, Under only when even digits dominate
                </label>
                <label className='saint-scanner__chk'>
                    <input
                        type='checkbox'
                        disabled={running}
                        checked={cfg.martingale}
                        onChange={e => set('martingale', e.target.checked)}
                    />
                    Martingale: raise the stake after each loss, reset after a win
                </label>
                {cfg.martingale && (
                    <label className='saint-scanner__field'>
                        <span>Martingale type</span>
                        <select disabled={running} value={cfg.martingaleMode} onChange={e => set('martingaleMode', e.target.value)}>
                            <option value='split'>Split: spread the loss recovery over several winning trades</option>
                            <option value='classic'>Classic: multiply the stake after a loss</option>
                        </select>
                    </label>
                )}
                {cfg.martingale && (
                    <p className='saint-scanner__warn' role='note'>
                        Martingale does not improve the odds. It wins small often and loses big rarely, and a losing
                        streak can hit your stake cap and stop loss fast. Keep the steps low.
                    </p>
                )}
                <label className='saint-scanner__chk'>
                    <input type='checkbox' checked={realOk} onChange={e => setRealOk(e.target.checked)} />
                    I understand and accept the risk if I run this on a REAL account
                </label>
                <div className='saint-scanner__actions'>
                    {!running ? (
                        <button type='button' className='saint-scanner__btn' onClick={start}>Start scanning</button>
                    ) : (
                        <button type='button' className='saint-scanner__btn saint-scanner__btn--stop' onClick={stop}>Stop</button>
                    )}
                    <span className='saint-scanner__stats' aria-live='polite'>
                        Trades {s.trades} · Wins {s.wins} · Losses {s.losses} · Session {Number(s.pnl).toFixed(2)}
                        {s.burst ? ` · FIRING ${s.burst.label} on ${s.burst.market} (${s.burst.done}/${s.burst.of})` : ''}
                    </span>
                </div>
                {msg && <div className='saint-scanner__err' role='alert'>{msg}</div>}
                {s.stopReason && !running && <div className='saint-scanner__err' role='status'>{s.stopReason}</div>}
            </div>

            <div className='saint-scanner__table' role='region' aria-label='Market scan' tabIndex={0}>
                <table>
                    <thead>
                        <tr>
                            <th scope='col'>Market</th>
                            <th scope='col'>Last 10 digits</th>
                            <th scope='col'>0-2 in 30</th>
                            <th scope='col'>7-9 in 30</th>
                            <th scope='col'>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {snap.markets.map((m: any) => {
                            const c = m.ev?.counts;
                            const low = c ? c[0] + c[1] + c[2] : '-';
                            const high = c ? c[7] + c[8] + c[9] : '-';
                            return (
                                <tr key={m.id} className={m.status.startsWith('SIGNAL') ? 'is-signal' : ''}>
                                    <th scope='row'>{m.name}</th>
                                    <td className='mono'>{m.digits.slice(-10).join(' ')}</td>
                                    <td>{low}</td>
                                    <td>{high}</td>
                                    <td>{m.status}</td>
                                </tr>
                            );
                        })}
                        {!snap.markets.length && (
                            <tr><td colSpan={5}>Press Start scanning to load live markets.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            <h3 className='saint-scanner__h3'>Activity</h3>
            <ul className='saint-scanner__log' aria-live='polite'>
                {logs.map((l, i) => (
                    <li key={i} className={`lvl-${l.level}`}><time>{l.t}</time> {l.msg}</li>
                ))}
                {!logs.length && <li>No activity yet.</li>}
            </ul>
        </section>
    );
};

export default SaintScanner;
