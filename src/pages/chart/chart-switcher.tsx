import React from 'react';
import './chart-switcher.scss';

type TProps = { symbol?: string; chart: React.ReactNode; reserve_right?: boolean };

/** Charts tab: standard SmartChart, or the SAINT Sniper chart (ATR Sniper SMC indicator). */
const ChartSwitcher = ({ symbol, chart, reserve_right }: TProps) => {
    const [mode, setMode] = React.useState<'standard' | 'sniper'>('standard');
    const frame = React.useRef<HTMLIFrameElement>(null);

    const post = React.useCallback(() => {
        if (!symbol) return;
        frame.current?.contentWindow?.postMessage({ type: 'analysis:set-symbol', symbol }, window.location.origin);
    }, [symbol]);

    React.useEffect(() => {
        post();
        const onMessage = (e: MessageEvent) => {
            if (e.origin === window.location.origin && e.data?.type === 'sniper:ready') post();
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [post]);

    return (
        <div className='chart-switcher' style={reserve_right ? { paddingRight: '36.6rem' } : undefined}>
            <div className='chart-switcher__bar' role='group' aria-label='Chart type'>
                <button
                    type='button'
                    className='chart-switcher__btn'
                    aria-pressed={mode === 'standard'}
                    onClick={() => setMode('standard')}
                >
                    Standard chart
                </button>
                <button
                    type='button'
                    className='chart-switcher__btn'
                    aria-pressed={mode === 'sniper'}
                    onClick={() => setMode('sniper')}
                >
                    SAINT Sniper (ATR + EMA signals)
                </button>
            </div>
            <div className='chart-switcher__body' hidden={mode !== 'standard'}>
                {chart}
            </div>
            {mode === 'sniper' && (
                <iframe
                    ref={frame}
                    title='SAINT Sniper chart: ATR Sniper SMC indicator'
                    src='/sniper/index.html'
                    className='chart-switcher__frame'
                />
            )}
        </div>
    );
};

export default ChartSwitcher;
