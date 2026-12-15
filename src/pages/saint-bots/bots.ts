import ascend_primer_xml from '../../external/bot-skeleton/scratch/xml/ascend-primer.xml';
import saint_guard_xml from '../../xml/saint_guard_digit_over.xml';
import saint_scalper_xml from '../../xml/saint_scalper_tick_momentum.xml';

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
