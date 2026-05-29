import React from 'react';
import { Text } from '@/components/shared_ui';
import { AI_BOTS, TAIBot } from '@/types/ai-bot';
import { Localize } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import AIBotCard from '../free-bots/components/ai-bot-card';
import LaunchAIBotModal from '../free-bots/components/launch-ai-bot-modal';
import './smart-trader-pro.scss';

const SmartTraderPro = () => {
    const { isDesktop } = useDevice();
    const [selected_bot, setSelectedBot] = React.useState<TAIBot | null>(null);
    const [is_modal_open, setModalOpen] = React.useState(false);

    const launchBot = (bot: TAIBot) => {
        setSelectedBot(bot);
        setModalOpen(true);
    };

    return (
        <div className='smart-trader-pro'>
            <div className='smart-trader-pro__header'>
                <Text as='h1' size='m' weight='bold' className='smart-trader-pro__title'>
                    <Localize i18n_default_text='Smart Trader Pro' />
                </Text>
                <Text size='xs' color='less-prominent' className='smart-trader-pro__subtitle'>
                    <Localize i18n_default_text='Launch the built-in digit trading setups from your active SMART TRADERS session.' />
                </Text>
            </div>

            <div className='smart-trader-pro__content'>
                <section className='smart-trader-pro__bots'>
                    <div
                        className={`smart-trader-pro__grid ${
                            isDesktop ? 'smart-trader-pro__grid--desktop' : 'smart-trader-pro__grid--mobile'
                        }`}
                    >
                        {AI_BOTS.map(bot => (
                            <AIBotCard key={bot.id} bot={bot} onLaunchBot={launchBot} />
                        ))}
                    </div>
                </section>

                <section className='smart-trader-pro__notes'>
                    <Text as='h2' size='s' weight='bold' className='smart-trader-pro__section-title'>
                        <Localize i18n_default_text='Trading logic' />
                    </Text>
                    <div className='smart-trader-pro__logic-list'>
                        <Text size='xs' color='general'>
                            <Localize i18n_default_text='Over 5 / Under 4 pairs use the same execution logic already trusted in the app: no analysis, one-last-digit analysis, and two-last-digit analysis.' />
                        </Text>
                        <Text size='xs' color='general'>
                            <Localize i18n_default_text='Over 5 / Under 5 starts after the latest digit is 5. The bot uses the current logged-in Deriv connection, so users do not log in again here.' />
                        </Text>
                    </div>
                </section>
            </div>

            {selected_bot && (
                <LaunchAIBotModal bot={selected_bot} isOpen={is_modal_open} onClose={() => setModalOpen(false)} />
            )}
        </div>
    );
};

export default SmartTraderPro;
