import React from 'react';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { isDemoAccount } from '@/utils/account-helpers';
import { MARKETS } from '../saint-scanner/scanner-engine';
import { DUAL_DEFAULTS, DualBot } from './dual-engine';
import '../saint-scanner/saint-scanner.scss';

const SaintDual = () => {
    const [cfg, setCfg] = React.useState({ ...DUAL_DEFAULTS });
    const [st, setSt] = React.useState<any>({ runs: 0, wins: 0, losses: 0, pnl: 0, running: false, stake: DUAL_DEFAULTS.stake, step: 0 });
    const [logs, setLogs] = React.useState<any[]>([]);
    const [realOk, setRealOk] = React.useState(false);
    const [msg, setMsg] = React.useState('');
    const bot = React.useRef<any>(null);
    React.useEffect(() => () => bot.current?.stop('Closed'), []);
    const set = (k: string, v: any) => setCfg(c => ({ ...c, [k]: v }));

    const start = () => {
        setMsg('');
        const acc: any = api_base.account_info || {};
        if (!api_base.is_authorized || !acc.loginid) return setMsg('Log in first (a Demo account is recommended), then press Start.');
        if (!isDemoAccount(acc.loginid) && !realOk) return setMsg('This is a REAL account. Tick the confirmation box, or switch to Demo.');
        setLogs([]);
        bot.current = new DualBot({
            cfg,
            getApi: () => api_base,
            getAccount: () => api_base.account_info || {},
            onUpdate: (s: any) => setSt(s),
            onLog: (l: any) => setLogs(p => [l, ...p].slice(0, 80)),
        });
        bot.current.start();
    };

    const fields: any[] = [
        ['stake', 'Stake (same for both)', 0.35, 0.01],
        ...(cfg.mode === 'scan'
            ? [
                  ['runsPerHit', 'Runs to take after a good market is found', 1, 1],
                  ['strictness', 'Strictness (lower = rarer 4s/5s needed)', 0.1, 0.05],
                  ['quietTicks', 'No 4 or 5 in the last N ticks', 1, 1],
              ]
            : []),
        ['maxRuns', 'Max runs', 1, 1],
        ['sessionTakeProfit', 'Session take profit', 0.5, 0.5],
        ['sessionStopLoss', 'Session stop loss', 0.5, 0.5],
        ...(cfg.martingale && cfg.martingaleMode === 'split'
            ? [
                  ['splitParts', 'Split recovery over this many winning runs', 1, 1],
                  ['martingaleMaxStake', 'Max stake per side', 0.35, 0.5],
              ]
            : []),
        ...(cfg.martingale && cfg.martingaleMode === 'classic'
            ? [
                  ['martingaleFactor', 'Stake multiplier after a losing run', 1.1, 0.1],
                  ['martingaleMaxSteps', 'Max losing runs in a row', 1, 1],
                  ['martingaleMaxStake', 'Max stake per side', 0.35, 0.5],
              ]
            : []),
    ];

    return (
        <section className='saint-scanner' aria-labelledby='saint-dual-title'>
            <h2 className='saint-scanner__title' id='saint-dual-title'>SAINT DUAL</h2>
            <p className='saint-scanner__sub'>
                Scans all 13 volatility markets for the ones where 4 and 5 (the digits that lose both sides) are scarce in the last 30 ticks, then buys Digit Over 5 and Digit Under 4 on the same tick, same stake each. Over 5 wins on 6-9, Under 4 wins
                on 0-3. Digits 4 and 5 lose both.
            </p>
            <p className='saint-scanner__warn' role='note'>
                About 80% of runs win a small net amount; about 20% (a 4 or 5) lose both stakes. After the payout cost
                the average result is slightly negative. Use a Demo account first.
            </p>
            <div className='saint-scanner__panel'>
                <label className='saint-scanner__field'>
                    <span>Mode</span>
                    <select disabled={st.running} value={cfg.mode} onChange={e => set('mode', e.target.value)}>
                        <option value='scan'>Scan all markets for scarce 4s and 5s (recommended)</option>
                        <option value='single'>Trade one market I choose</option>
                    </select>
                </label>
                {cfg.mode === 'single' && (
                    <label className='saint-scanner__field'>
                        <span>Market</span>
                        <select disabled={st.running} value={cfg.symbol} onChange={e => set('symbol', e.target.value)}>
                            {MARKETS.map(m => (<option key={m.id} value={m.id}>{m.name}</option>))}
                        </select>
                    </label>
                )}
                <div className='saint-scanner__grid'>
                    {fields.map(([k, label, min, step]) => (
                        <label key={k} className='saint-scanner__field'>
                            <span>{label}</span>
                            <input type='number' min={min} step={step} disabled={st.running} value={(cfg as any)[k]} onChange={e => set(k, Number(e.target.value))} />
                        </label>
                    ))}
                </div>
                <label className='saint-scanner__chk'>
                    <input type='checkbox' disabled={st.running} checked={cfg.martingale} onChange={e => set('martingale', e.target.checked)} />
                    Martingale: raise the stake after a net-losing run, reset after a win
                </label>
                {cfg.martingale && (
                    <label className='saint-scanner__field'>
                        <span>Martingale type</span>
                        <select disabled={st.running} value={cfg.martingaleMode} onChange={e => set('martingaleMode', e.target.value)}>
                            <option value='split'>Split: spread the loss recovery over several runs</option>
                            <option value='classic'>Classic: multiply the stake after a loss</option>
                        </select>
                    </label>
                )}
                {cfg.martingale && cfg.martingaleMode === 'split' && (
                    <p className='saint-scanner__warn' role='note'>
                        After a net loss, the amount owed is split into parts. Each next run stakes just enough that one
                        win recovers one part (plus the stake you set), until everything owed is back, then it returns
                        to the base stake. Smaller steps than classic, but recovery takes longer and a 4 or 5 mid-recovery
                        adds to what is owed.
                    </p>
                )}
                <label className='saint-scanner__chk'>
                    <input type='checkbox' checked={realOk} onChange={e => setRealOk(e.target.checked)} />
                    I understand and accept the risk if I run this on a REAL account
                </label>
                <div className='saint-scanner__actions'>
                    {!st.running ? (
                        <button type='button' className='saint-scanner__btn' onClick={start}>Start</button>
                    ) : (
                        <button type='button' className='saint-scanner__btn saint-scanner__btn--stop' onClick={() => bot.current?.stop()}>Stop</button>
                    )}
                    <span className='saint-scanner__stats' aria-live='polite'>
                        Runs {st.runs} · Net wins {st.wins} · Net losses {st.losses} · Session {Number(st.pnl).toFixed(2)} · Next stake {Number(st.stake).toFixed(2)} each{st.owed > 0 ? ` · Owed ${Number(st.owed).toFixed(2)}` : ''}
                    </span>
                </div>
                {msg && <div className='saint-scanner__err' role='alert'>{msg}</div>}
                {st.stopReason && !st.running && <div className='saint-scanner__err' role='status'>{st.stopReason}</div>}
            </div>
            {cfg.mode === 'scan' && (
                <div className='saint-scanner__table' role='region' aria-label='Market scan' tabIndex={0}>
                    <table>
                        <thead>
                            <tr>
                                <th scope='col'>Market</th>
                                <th scope='col'>Last 10 digits</th>
                                <th scope='col'>4s + 5s in 30</th>
                                <th scope='col'>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {(st.markets || []).map((m: any) => (
                                <tr key={m.id} className={m.status === 'SIGNAL' ? 'is-signal' : ''}>
                                    <th scope='row'>{m.name}</th>
                                    <td className='mono'>{m.digits.join(' ')}</td>
                                    <td>{m.ev?.ready ? `${m.ev.c45} (normal ${m.ev.expected.toFixed(0)})` : '-'}</td>
                                    <td>{m.status}</td>
                                </tr>
                            ))}
                            {!(st.markets || []).length && <tr><td colSpan={4}>Press Start to load live markets.</td></tr>}
                        </tbody>
                    </table>
                </div>
            )}
            <h3 className='saint-scanner__h3'>Activity</h3>
            <ul className='saint-scanner__log' aria-live='polite'>
                {logs.map((l, i) => (<li key={i} className={`lvl-${l.level}`}><time>{l.t}</time> {l.msg}</li>))}
                {!logs.length && <li>No activity yet.</li>}
            </ul>
        </section>
    );
};

export default SaintDual;
