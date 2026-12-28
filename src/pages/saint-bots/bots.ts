import ascend_primer_xml from '../../external/bot-skeleton/scratch/xml/ascend-primer.xml';
import saint_guard_xml from '../../xml/saint_guard_digit_over.xml';
import saint_scalper_xml from '../../xml/saint_scalper_tick_momentum.xml';
import saint_target_xml from '../../xml/saint_target_10_to_20.xml';
import saint_dual_xml from '../../xml/saint_dual_alternating.xml';
import saint_ou_scan_xml from '../../xml/saint_overunder_scan30.xml';
import saint_any_xml from '../../xml/saint_any_trade_split.xml';

export type TSaintBot = {
    id: string;
    name: string;
    market: string;
    contract: string;
    description: string;
    risk: string[];
    notes: string;
    xml: string;
};

/**
 * SAINT BOTS registry. To add a bot: drop its Blockly XML in src/xml,
 * import it above and append an entry here.
 */
export const SAINT_BOTS: TSaintBot[] = [
    {
        id: 'saint-guard-digit-over',
        name: 'SAINT Guard — Digit Over 2',
        market: 'Volatility 100 (1s)',
        contract: 'Digits Over 2 · 1 tick',
        description:
            'Flat-stake digit bot with hard session limits. Buys Over 2 only when the last digit is 2 or lower, then re-enters instantly.',
        risk: ['Stake 1 USD (flat)', 'Take profit +3 USD', 'Stop loss −5 USD', 'Stops after 4 losses in a row'],
        notes: 'Digits are random: the filter adds no edge. The limits only cap your session loss. Test on Demo first.',
        xml: saint_guard_xml,
    },
    {
        id: 'saint-scalper-tick-momentum',
        name: 'SAINT Scalper — Tick Momentum',
        market: 'Volatility 100 (1s)',
        contract: 'Rise/Fall · 5 ticks',
        description:
            'Short-hold scalper. Buys Rise after 3 up-ticks in a row and Fall after 3 down-ticks, flat stake, instant re-entry after each trade.',
        risk: [
            'Stake 1 USD (flat, no martingale)',
            'Take profit +3 USD / stop loss −5 USD',
            'Stops after 4 losses in a row',
            'Stops after 30 trades per run',
        ],
        notes: 'Tick momentum has no proven edge on synthetic indices, and scalping multiplies the payout cost. Demo only until you have 100+ trades of results.',
        xml: saint_scalper_xml,
    },
    {
        id: 'saint-target-double',
        name: 'SAINT Target — Double Up (10 → 20)',
        market: 'Volatility 100 (1s)',
        contract: 'Rise · 5 ticks',
        description:
            'Bold-play target bot. Stakes only what is needed to reach the 20 USD target (the whole balance at first, then smaller top-ups), and stops the moment the target is hit or the balance is gone.',
        risk: [
            'Target: balance 20 USD (edit the target block)',
            'Stake = amount needed to reach target, capped at balance',
            'About 45% chance of success, about 55% chance of losing the whole balance',
            'Stops at target or when balance is below 0.35 USD',
        ],
        notes: 'No bot can guarantee this. Bold play is the best possible approach for a fixed target, but it is a coin flip with a small house edge. Use a Demo account first; only risk money you can afford to lose, never rent money.',
        xml: saint_target_xml,
    },
    {
        id: 'saint-dual-alternating',
        name: 'SAINT Dual-Lite — Over 5 / Under 4 (alternating)',
        market: 'Volatility 100 (1s)',
        contract: 'Digits Over 5 / Under 4 · 1 tick',
        description:
            'Blockly version of Dual with split martingale. A Blockly bot can buy only one contract per run, so it alternates Over 5 and Under 4 each run instead of buying both together. The Dual tab is the true simultaneous version.',
        risk: [
            'Base stake 1 USD, max stake 10 USD (edit the blocks)',
            'Split martingale: a loss is recovered over 3 winning runs, then back to base stake',
            'Stops at +5 USD profit or -10 USD loss',
            'Each run wins about 40% of the time, so losing streaks are common',
        ],
        notes: 'Single-leg: it wins 40% of runs, unlike the Dual tab which wins about 80% of runs by a small amount. Demo first. Martingale does not change the odds.',
        xml: saint_dual_xml,
    },
    {
        id: 'saint-overunder-scan30',
        name: 'SAINT Over 2 / Under 7 — 30-Tick Scanner',
        market: 'Volatility 100 (1s)',
        contract: 'Digits Over 2 / Under 7 · 1 tick',
        description:
            'Counts the last 30 digits. If odd digits dominate the last 5 ticks it targets Over 2 (the only odd losing digit is 1); if even digits dominate it targets Under 7 (the only even losing digit is 8). It buys only when that side also has scarce losing digits and the parity still matches. Split martingale recovers losses over 3 winning runs.',
        risk: [
            'Side by recent parity: odd majority in last 5 ticks = Over 2, even majority = Under 7',
            'Buys when its losing digits appear at most 3 times in 30 ticks and not in the last 5',
            'Base stake 1 USD, max stake 10 USD (edit the blocks)',
            'Split martingale: loss recovered over 3 winning runs, then base stake',
            'Stops at +5 USD profit or -10 USD loss',
        ],
        notes: 'Digits are random, so a quiet stretch does not make the next digit safer. A Blockly bot is locked to one market; change the market in Trade parameters. Demo first.',
        xml: saint_ou_scan_xml,
    },
    {
        id: 'saint-any-trade-split',
        name: 'SAINT Any-Trade — Split Martingale',
        market: 'Any (default Volatility 100 (1s))',
        contract: 'Any trade type (default Rise/Fall · 5 ticks)',
        description:
            'A blank-strategy bot with split martingale built in. Pick any market and trade type in Trade parameters, set the Purchase block to match, and it buys every run. A loss is recovered over 3 winning runs, then back to base stake.',
        risk: [
            'Base stake 1 USD, max stake 10 USD (edit the blocks)',
            'Split martingale: recovery spread over 3 winning runs (parts)',
            'Stops at +5 USD profit, -10 USD loss or 100 runs',
            'No entry filter: it trades every run',
        ],
        notes: 'To change the trade: edit Trade parameters, then set the Purchase block (Purchase conditions) to the matching contract. For digit trades also add a prediction. Martingale does not change the odds. Demo first.',
        xml: saint_any_xml,
    },
    {
        id: 'ascend-primer',
        name: 'Ascend Primer',
        market: 'Original default bot',
        contract: 'Deriv starter strategy',
        description: 'The starter bot that shipped as the default in Bot Builder.',
        risk: ['Review stake and limits in the blocks before running'],
        notes: 'Always run on a Demo account first.',
        xml: ascend_primer_xml,
    },
];
