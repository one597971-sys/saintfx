import React from 'react';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { isDemoAccount } from '@/utils/account-helpers';
import { SCALP_DEFAULTS, SCALP_MARKETS, ScalpBot } from './scalp-engine';
import '../saint-scanner/saint-scanner.scss';

const SaintScalp = () => {
    const [cfg, setCfg] = React.useState<any>({ ...SCALP_DEFAULTS });
    const [snap, setSnap] = React.useState<any>({ markets: [], stats: { running: false, trades: 0, wins: 0, losses: 0, pnl: 0 } });
    const [logs, setLogs] = React.useState<any[]>([]);
    const [realOk, setRealOk] = React.useState(false);
    const [msg, setMsg] = React.useState('');
    const bot = React.useRef<any>(null);
    React.useEffect(() => () => bot.current?.stop('Closed'), []);
    const set = (k: string, v: any) => setCfg((c: any) => ({ ...c, [k]: v }));
    const toggle = (id: string) =>
        setCfg((c: any) => ({ ...c, symbols: c.symbols.includes(id) ? c.symbols.filter((x: string) => x !== id) : [...c.symbols, id] }));

    const start = () => {
        setMsg('');
        const acc: any = api_base.account_info || {};
        if (!api_base.is_authorized || !acc.loginid) return setMsg('Log in first (a Demo account is recommended), then press Start.');
        if (!isDemoAccount(acc.loginid) && !realOk) return setMsg('This is a REAL account. Tick the confirmation box, or switch to Demo.');
        if (!cfg.symbols.length) return setMsg('Pick at least one market.');
        setLogs([]);
        bot.current = new ScalpBot({
            cfg,
            getApi: () => api_base,
            getAccount: () => api_base.account_info || {},
            onUpdate: (s: any) => setSnap(s),
            onLog: (l: any) => setLogs(p => [l, ...p].slice(0, 80)),
        });
        bot.current.start();
    };
    const s = snap.stats;
    const fields: any[] = [
        ['stake', 'Stake', 1, 0.5],
        ...(cfg.targetMode === 'pips'
            ? [
                  ['takeProfitPips', 'Take profit (pips)', 0.5, 0.5],
                  ['stopLossPips', 'Stop loss (pips)', 0.5, 0.5],
              ]
            : [
                  ['takeProfitPct', 'Take profit (% of stake) - 50 = half the stake', 10, 5],
                  ['stopLossPct', 'Stop loss (% of stake)', 10, 5],
              ]),
        ...(cfg.entryMode === 'trend' ? [['minTrend', 'Minimum trend strength (higher = only strong trends)', 0.2, 0.2]] : []),
        ['multiplier', 'Multiplier (nearest available is used)', 5, 5],
        ['maxHoldMinutes', 'Force close after (minutes)', 1, 1],
        ['cooldownCandles', 'Pause per market after a trade (candles)', 0, 1],
        ['sessionTakeProfit', 'Session take profit', 0.5, 0.5],
        ['sessionStopLoss', 'Session stop loss', 0.5, 0.5],
        ['maxTrades', 'Max trades per session', 1, 1],
        ['maxLossStreak', 'Stop after N losses in a row', 1, 1],
    ];

    return (
        <section className='saint-scanner' aria-labelledby='saint-scalp-title'>
            <h2 className='saint-scanner__title' id='saint-scalp-title'>SAINT SCALP</h2>
            <p className='saint-scanner__sub'>
                Scalps forex, gold, silver, crypto and stock indices with multiplier contracts. Entry: Trend mode ranks all selected
                markets by trend strength (20 vs 50 EMA, in ATRs) on closed 1-minute candles and trades the strongest
                one with the trend; Signal mode uses a 5/13 EMA cross. Every trade closes itself at the take profit you
                set, in pips or as a % of the stake.
            </p>
            <p className='saint-scanner__warn' role='note'>
                Small pip targets with equal stop loss need a win rate above 50% to break even, and Deriv's multiplier
                commission and the spread eat a larger share of a small target. Gold, crypto and indices use their own
                unit as one pip (gold 0.10, silver 0.01, BTC 1, ETH 0.10, indices 1 point). No signal guarantees that. Forex and indices close at
                weekends and outside market hours. Use a Demo account first.
            </p>
            <div className='saint-scanner__panel'>
                <fieldset className='saint-scanner__fs' disabled={s.running}>
                    <legend>Markets to scan</legend>
                    {SCALP_MARKETS.map(m => (
                        <label key={m.id} className='saint-scanner__chk'>
                            <input type='checkbox' checked={cfg.symbols.includes(m.id)} onChange={() => toggle(m.id)} />
                            {m.name}
                        </label>
                    ))}
                </fieldset>
                <div className='saint-scanner__grid'>
                    <label className='saint-scanner__field'>
                        <span>Entry</span>
                        <select disabled={s.running} value={cfg.entryMode} onChange={e => set('entryMode', e.target.value)}>
                            <option value='trend'>Trend: enter with the strongest trend</option>
                            <option value='cross'>Signal: 5/13 EMA cross</option>
                        </select>
                    </label>
                    <label className='saint-scanner__field'>
                        <span>Target measured in</span>
                        <select disabled={s.running} value={cfg.targetMode} onChange={e => set('targetMode', e.target.value)}>
                            <option value='pips'>Pips</option>
                            <option value='percent'>% of stake (50 = half the stake)</option>
                        </select>
                    </label>
                    {fields.map(([k, label, min, step]) => (
                        <label key={k} className='saint-scanner__field'>
                            <span>{label}</span>
                            <input type='number' min={min} step={step} disabled={s.running} value={cfg[k]} onChange={e => set(k, Number(e.target.value))} />
                        </label>
                    ))}
                </div>
                <label className='saint-scanner__chk'>
                    <input type='checkbox' checked={realOk} onChange={e => setRealOk(e.target.checked)} />
                    I understand and accept the risk if I run this on a REAL account
                </label>
                <div className='saint-scanner__actions'>
                    {!s.running ? (
                        <button type='button' className='saint-scanner__btn' onClick={start}>Start scalping</button>
                    ) : (
                        <button type='button' className='saint-scanner__btn saint-scanner__btn--stop' onClick={() => bot.current?.stop()}>Stop</button>
                    )}
                    <span className='saint-scanner__stats' aria-live='polite'>
                        Trades {s.trades} · Wins {s.wins} · Losses {s.losses} · Session {Number(s.pnl).toFixed(2)}
                        {s.open ? ` · OPEN: ${s.open}` : ''}
                    </span>
                </div>
                {msg && <div className='saint-scanner__err' role='alert'>{msg}</div>}
                {s.stopReason && !s.running && <div className='saint-scanner__err' role='status'>{s.stopReason}</div>}
            </div>
            <div className='saint-scanner__table' role='region' aria-label='Markets' tabIndex={0}>
                <table>
                    <thead>
                        <tr><th scope='col'>Market</th><th scope='col'>Last price</th><th scope='col'>Multiplier</th><th scope='col'>Candles</th><th scope='col'>Status</th></tr>
                    </thead>
                    <tbody>
                        {snap.markets.map((m: any) => (
                            <tr key={m.id} className={String(m.status).startsWith('SIGNAL') ? 'is-signal' : ''}>
                                <th scope='row'>{m.name}</th>
                                <td className='mono'>{m.last ?? '-'}</td>
                                <td>{m.multiplier ? `x${m.multiplier}` : '-'}</td>
                                <td>{m.bars}</td>
                                <td>{m.status}</td>
                            </tr>
                        ))}
                        {!snap.markets.length && <tr><td colSpan={5}>Press Start scalping to load live markets.</td></tr>}
                    </tbody>
                </table>
            </div>
            <h3 className='saint-scanner__h3'>Activity</h3>
            <ul className='saint-scanner__log' aria-live='polite'>
                {logs.map((l, i) => (<li key={i} className={`lvl-${l.level}`}><time>{l.t}</time> {l.msg}</li>))}
                {!logs.length && <li>No activity yet.</li>}
            </ul>
        </section>
    );
};

export default SaintScalp;
