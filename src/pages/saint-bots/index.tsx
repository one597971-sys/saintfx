import React from 'react';
import { observer } from 'mobx-react-lite';
import { DBOT_TABS } from '@/constants/bot-contents';
import { useStore } from '@/hooks/useStore';
import { SAINT_BOTS, TSaintBot } from './bots';
import './saint-bots.scss';

const waitForWorkspace = async () => {
    for (let i = 0; i < 40; i++) {
        if (window.Blockly?.derivWorkspace?.asyncClear) return true;
        await new Promise(r => setTimeout(r, 250));
    }
    return false;
};

const SaintBots = observer(() => {
    const { dashboard, load_modal } = useStore();
    const [busy, setBusy] = React.useState<string | null>(null);
    const [error, setError] = React.useState<string>('');

    const openInBuilder = async (bot: TSaintBot) => {
        setError('');
        setBusy(bot.id);
        try {
            dashboard.setActiveTab(DBOT_TABS.BOT_BUILDER);
            if (!(await waitForWorkspace())) throw new Error('Bot Builder is still loading. Try again in a moment.');
            await load_modal.loadStrategyToBuilder({
                id: bot.id,
                name: bot.name,
                save_type: 'local',
                timestamp: Date.now(),
                xml: bot.xml,
            });
        } catch (e) {
            setError((e as Error).message || 'Could not load the bot.');
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className='saint-bots'>
            <h2 className='saint-bots__title'>SAINT BOTS</h2>
            <p className='saint-bots__sub'>
                Your bot library. Open a bot in Bot Builder, switch to a Demo account, then press Run.
            </p>
            {error && <div className='saint-bots__error'>{error}</div>}
            <div className='saint-bots__grid'>
                {SAINT_BOTS.map(bot => (
                    <div className='saint-bots__card' key={bot.id}>
                        <div className='saint-bots__name'>{bot.name}</div>
                        <div className='saint-bots__meta'>
                            {bot.market} · {bot.contract}
                        </div>
                        <p>{bot.description}</p>
                        <ul>
                            {bot.risk.map(r => (
                                <li key={r}>{r}</li>
                            ))}
                        </ul>
                        <div className='saint-bots__notes'>{bot.notes}</div>
                        <button
                            type='button'
                            className='saint-bots__btn'
                            disabled={busy !== null}
                            onClick={() => openInBuilder(bot)}
                        >
                            {busy === bot.id ? 'Loading…' : 'Open in Bot Builder'}
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
});

export default SaintBots;
