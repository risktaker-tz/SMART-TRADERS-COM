import React, { useEffect, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { botNotification } from '@/components/bot-notification/bot-notification';
import CustomLoader from '@/components/shared_ui/custom-loader';
import Text from '@/components/shared_ui/text';
import usePublicFeatureFlags from '@/hooks/usePublicFeatureFlags';
import { AI_BOTS, TAIBot } from '@/types/ai-bot';
import { TBotCategory, TBotData } from '@/types/bot';
import { loadBotFromUrl } from '@/utils/bot-loader';
import { getFavoriteBotIds, subscribeToFavoriteBots, toggleFavoriteBot } from '@/utils/bot-favorites';
import { fetchActiveBotCategories, fetchBots } from '@/utils/supabase/bots';
import { localize } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import AIBotCard from './components/ai-bot-card';
import BotCard from './components/bot-card';
import LaunchAIBotModal from './components/launch-ai-bot-modal';
import './free-bots.scss';

type TFreeBotsProps = {
    handleTabChange: (active_number: number) => void;
};

const TABS = [
    { id: 'freebots', label: 'Freebots' },
    { id: 'ai_bots', label: 'Ai bots' },
    { id: 'strategy', label: 'Strategy' },
];

const FreeBots = observer(({ handleTabChange }: TFreeBotsProps) => {
    const { isDesktop } = useDevice();
    const { flags } = usePublicFeatureFlags();
    const [activeTab, setActiveTab] = useState('freebots');
    const [bots, setBots] = useState<TBotData[]>([]);
    const [categories, setCategories] = useState<TBotCategory[]>([]);
    const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
    const [isLoading, setIsLoading] = useState(true);
    const [loadingBotId, setLoadingBotId] = useState<string | null>(null);
    const [favoriteBotIds, setFavoriteBotIds] = useState<string[]>(() => getFavoriteBotIds());
    const [selectedBot, setSelectedBot] = useState<TAIBot | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);

    const handleLaunchBot = (bot: TAIBot) => {
        setSelectedBot(bot);
        setIsModalOpen(true);
    };

    const handleCloseModal = () => {
        setIsModalOpen(false);
        setSelectedBot(null);
    };

    useEffect(() => {
        if (!flags.ai_bot_enabled && activeTab === 'ai_bots') {
            setActiveTab('freebots');
        }
    }, [activeTab, flags.ai_bot_enabled]);

    useEffect(() => {
        return subscribeToFavoriteBots(() => setFavoriteBotIds(getFavoriteBotIds()));
    }, []);

    useEffect(() => {
        const loadBots = async () => {
            setIsLoading(true);
            try {
                const [fetchedBots, fetchedCategories] = await Promise.all([fetchBots(), fetchActiveBotCategories()]);
                setBots(fetchedBots);
                setCategories(fetchedCategories);
                setActiveCategoryId(previousCategoryId => {
                    if (previousCategoryId === 'all') return previousCategoryId;
                    return fetchedCategories.some(category => category.id === previousCategoryId) ? previousCategoryId : 'all';
                });
            } catch (error) {
                console.error('Failed to load bots:', error);
            } finally {
                setIsLoading(false);
            }
        };

        loadBots();
    }, []);

    const handleLoadBot = async (bot: TBotData) => {
        if (!bot.bot_file_url) {
            botNotification(localize('Bot file is not available.'), undefined, {
                className: 'error-toast',
            });
            return;
        }

        setLoadingBotId(bot.bot_id);
        try {
            await loadBotFromUrl(bot.bot_file_url, bot.bot_name, handleTabChange);
            botNotification(localize('Bot loaded successfully!'), undefined, {
                className: 'success-toast',
            });
        } catch (error) {
            console.error('Failed to load bot:', error);
            botNotification(localize('Failed to load bot. Please try again.'), undefined, {
                className: 'error-toast',
            });
        } finally {
            setLoadingBotId(null);
        }
    };

    const handleToggleFavorite = (bot: TBotData) => {
        const nextFavoriteIds = toggleFavoriteBot(bot.bot_id);
        setFavoriteBotIds(nextFavoriteIds);
        botNotification(
            nextFavoriteIds.includes(bot.bot_id)
                ? localize('Bot added to Smart Trader Pro.')
                : localize('Bot removed from Smart Trader Pro.'),
            undefined,
            { className: 'success-toast' }
        );
    };

    const renderFreeBotsContent = () => {
        if (isLoading) {
            return (
                <div className='free-bots__loading'>
                    <CustomLoader size='medium' />
                    <Text as='p' size='s' className='free-bots__loading-text'>
                        {localize('Loading free bots...')}
                    </Text>
                </div>
            );
        }

        const visibleBots =
            activeCategoryId === 'all' ? bots : bots.filter(bot => bot.category_id === activeCategoryId);

        return (
            <>
                <div className='free-bots__header'>
                    <h1 className='free-bots__title'>{localize('Free Bots')}</h1>
                    <p className='free-bots__subtitle'>
                        {localize('Browse and load pre-built trading bots to get started quickly.')}
                    </p>
                </div>
                <div className='free-bots__category-tabs'>
                    <button
                        className={classNames('free-bots__category-tab', {
                            'free-bots__category-tab--active': activeCategoryId === 'all',
                        })}
                        onClick={() => setActiveCategoryId('all')}
                    >
                        {localize('All Bots')}
                    </button>
                    {categories.map(category => (
                        <button
                            key={category.id}
                            className={classNames('free-bots__category-tab', {
                                'free-bots__category-tab--active': activeCategoryId === category.id,
                            })}
                            onClick={() => setActiveCategoryId(category.id)}
                        >
                            {category.category_name}
                        </button>
                    ))}
                </div>
                {visibleBots.length === 0 ? (
                    <div className='free-bots__empty free-bots__empty--category'>
                        <Text as='p' size='s' className='free-bots__empty-text'>
                            {localize('No bots available in this category yet.')}
                        </Text>
                    </div>
                ) : (
                <div className={`free-bots__grid ${isDesktop ? 'free-bots__grid--desktop' : 'free-bots__grid--mobile'}`}>
                    {visibleBots.map(bot => (
                        <BotCard
                            key={bot.uuid}
                            bot={bot}
                            onLoadBot={handleLoadBot}
                            isLoading={loadingBotId === bot.bot_id}
                            isFavorite={favoriteBotIds.includes(bot.bot_id)}
                            onToggleFavorite={handleToggleFavorite}
                        />
                    ))}
                </div>
                )}
            </>
        );
    };

    return (
        <div className='free-bots'>
            <div className='free-bots__tabs'>
                {TABS.filter(tab => flags.ai_bot_enabled || tab.id !== 'ai_bots').map(tab => (
                    <div
                        key={tab.id}
                        className={classNames('free-bots__tab', {
                            'free-bots__tab--active': activeTab === tab.id,
                        })}
                        onClick={() => setActiveTab(tab.id)}
                    >
                        <Text size='s'>{tab.label}</Text>
                    </div>
                ))}
            </div>

            <div className='free-bots__content'>
                {activeTab === 'freebots' && renderFreeBotsContent()}
                {flags.ai_bot_enabled && activeTab === 'ai_bots' && (
                    <div className='free-bots__grid'>
                        {AI_BOTS.map(bot => (
                            <AIBotCard
                                key={bot.id}
                                bot={bot}
                                onLaunchBot={handleLaunchBot}
                            />
                        ))}
                    </div>
                )}
                {activeTab === 'strategy' && (
                    <div className='free-bots__strategy'>
                        <div className='free-bots__strategy-panel'>
                            <h2 className='free-bots__strategy-title'>Even Strategy & Entry</h2>
                            <div className='free-bots__strategy-content'>
                                <p>
                                    <strong>Criteria:</strong> When numbers (2, 4, 6, 8) indicate 11.5% and above, place an Even contract type in all volatilities from Volatility 10 index to Volatility 100 index.
                                </p>
                                <p>
                                    <strong>Main Volatility:</strong> Volatility 100 index.
                                </p>
                                <p>
                                    <strong>Entry Point:</strong> Make sure the cursor hits 4 or 5 times on odd numbers, then run your bot if it hits any Even number.
                                </p>
                                <p className='free-bots__strategy-note'>
                                    <em>Do not rush! Wait for confirmation of an Even number before running your bot.</em>
                                </p>
                            </div>
                        </div>

                        <div className='free-bots__strategy-panel'>
                            <h2 className='free-bots__strategy-title'>Odd Strategy & Entry</h2>
                            <div className='free-bots__strategy-content'>
                                <p>
                                    <strong>Criteria:</strong> When numbers (1, 3, 5, 7, 9) indicate 11% and above, place an Odd contract type.
                                </p>
                                <p>
                                    <strong>Main Volatility:</strong> Volatility 75 index.
                                </p>
                                <p>
                                    <strong>Entry Point:</strong> Make sure the cursor hits 3 or 4 times on even numbers, then run your bot if it hits any Odd number.
                                </p>
                                <p className='free-bots__strategy-note'>
                                    <em>Do not rush! Wait for confirmation of an Odd number before running your bot.</em>
                                </p>
                            </div>
                        </div>

                        <div className='free-bots__strategy-panel'>
                            <h2 className='free-bots__strategy-title'>Over/Under Strategies & Entries</h2>
                            <div className='free-bots__strategy-content'>
                                <div className='free-bots__strategy-subsection'>
                                    <h3 className='free-bots__strategy-subtitle'>Over 0 & 1</h3>
                                    <p>
                                        <strong>Criteria:</strong> Use 1 tick. Green bar should have 10.5% and above. Red bar should have 9% and below.
                                    </p>
                                    <p>
                                        <strong>Entry Point:</strong> Wait for the moving cursor to hit 0 or 1 once or twice before trading Over 0 or 1.
                                    </p>
                                </div>

                                <div className='free-bots__strategy-subsection'>
                                    <h3 className='free-bots__strategy-subtitle'>Over 2</h3>
                                    <p>
                                        <strong>Criteria:</strong> Any digit among 3, 4, 5, 6, 7, 8, or 9 should be at least 10% and above.
                                    </p>
                                    <p>
                                        <strong>Entry Point:</strong> If the last trade ends in Under 2, trade Over when the cursor hits 0, 1, or 2.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className='free-bots__strategy-panel'>
                            <h2 className='free-bots__strategy-title'>Matches & Differs Strategies</h2>
                            <div className='free-bots__strategy-content'>
                                <div className='free-bots__strategy-subsection'>
                                    <h3 className='free-bots__strategy-subtitle'>Digit Differs Strategy</h3>
                                    <p>
                                        <strong>Criteria:</strong> Use 1 Tick. Predict digit with less than 9%. Green bar should be below 12%.
                                    </p>
                                    <p>
                                        <strong>Entry Point:</strong> Ensure the predicted number has been hit once before entering the trade.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className='free-bots__strategy-panel'>
                            <h2 className='free-bots__strategy-title'>Rise and Fall Strategies</h2>
                            <div className='free-bots__strategy-content'>
                                <div className='free-bots__strategy-subsection'>
                                    <h3 className='free-bots__strategy-subtitle'>Rise Strategy</h3>
                                    <p>
                                        <strong>Criteria:</strong> Use moving averages, trend lines, and volume analysis to confirm an upward momentum.
                                    </p>
                                    <p>
                                        <strong>Entry Timing:</strong> Wait for a pullback or consolidation near support levels before entering a trade.
                                    </p>
                                    <p>
                                        <strong>Risk Management:</strong> Place stop-loss orders just below key support levels to minimize potential losses.
                                    </p>
                                </div>

                                <div className='free-bots__strategy-subsection'>
                                    <h3 className='free-bots__strategy-subtitle'>Fall Strategy</h3>
                                    <p>
                                        <strong>Criteria:</strong> Use moving averages and trend lines to detect downward momentum.
                                    </p>
                                    <p>
                                        <strong>Entry Timing:</strong> Wait for a brief consolidation or bounce near resistance levels before initiating the trade.
                                    </p>
                                    <p>
                                        <strong>Risk Management:</strong> Place stop-loss orders above key resistance levels to protect capital.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            
            {flags.ai_bot_enabled && selectedBot && (
                <LaunchAIBotModal
                    isOpen={isModalOpen}
                    bot={selectedBot}
                    onClose={handleCloseModal}
                />
            )}
        </div>
    );
});

export default FreeBots;
