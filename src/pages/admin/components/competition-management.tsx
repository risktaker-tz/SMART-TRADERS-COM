import React, { useEffect, useMemo, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { botNotification } from '@/components/bot-notification/bot-notification';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import {
    fetchAdminCompetitionConfig,
    saveCompetitionAdminConfig,
    TCompetitionAdminConfig,
    TCompetitionPrize,
    TCompetitionStatus,
    TCompetitionUnit,
} from '@/utils/supabase/competitions';
import { localize } from '@deriv-com/translations';
import '../admin.scss';

const DEFAULT_TERMS =
    'Competition is strictly for real Deriv accounts. Demo accounts are not eligible. By joining, the participant allows SMART TRADERS to monitor real-account trading activity for ranking. The first qualifying trade after signup locks the starting balance. Deposits after the starting balance is locked cause automatic disqualification. Withdrawals are allowed and reduce the growth calculation.';

const toDatetimeLocal = (value?: string | null) => {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const fromDatetimeLocal = (value: string) => (value ? new Date(value).toISOString() : null);

const addDuration = (startsAt: string | null | undefined, unit?: TCompetitionUnit, durationValue?: number) => {
    if (!startsAt) return null;
    const date = new Date(startsAt);
    if (!Number.isFinite(date.getTime())) return null;
    const duration = Math.max(1, Number(durationValue || 1));

    if (unit === 'hourly') date.setHours(date.getHours() + duration);
    if (unit === 'daily') date.setDate(date.getDate() + duration);
    if (unit === 'weekly') date.setDate(date.getDate() + duration * 7);
    if (unit === 'monthly') date.setMonth(date.getMonth() + duration);

    return date.toISOString();
};

const createDefaultPrizes = (count = 3): TCompetitionPrize[] =>
    Array.from({ length: count }, (_, index) => ({
        rank_position: index + 1,
        prize_amount: 0,
        prize_currency: 'USD',
    }));

const CompetitionManagement = observer(() => {
    const [config, setConfig] = useState<TCompetitionAdminConfig>({
        feature_enabled: false,
        status: 'disabled',
        title: 'Trading Competition',
        description: 'Compete using a real Deriv account and rank by backend-calculated percentage growth.',
        competition_type: 'monthly',
        duration_value: 1,
        starts_at: null,
        ends_at: null,
        prize_positions: 3,
        prizes: createDefaultPrizes(),
        terms_version: 'v1',
        terms_text: DEFAULT_TERMS,
    });
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        let isMounted = true;

        fetchAdminCompetitionConfig()
            .then(loadedConfig => {
                if (!isMounted) return;
                const prizeCount = Math.min(Math.max(Number(loadedConfig.prize_positions || 3), 1), 10);
                const loadedPrizes = loadedConfig.prizes?.length ? loadedConfig.prizes : createDefaultPrizes(prizeCount);

                setConfig({
                    ...loadedConfig,
                    competition_type: loadedConfig.competition_type || 'monthly',
                    duration_value: loadedConfig.duration_value || 1,
                    prize_positions: prizeCount,
                    prizes: createDefaultPrizes(prizeCount).map(defaultPrize => ({
                        ...defaultPrize,
                        ...(loadedPrizes.find(prize => prize.rank_position === defaultPrize.rank_position) || {}),
                    })),
                    terms_text: loadedConfig.terms_text || DEFAULT_TERMS,
                });
            })
            .catch(error => {
                console.error('Failed to load competition config:', error);
                botNotification(localize('Failed to load competition settings.'), undefined, { className: 'error-toast' });
            })
            .finally(() => {
                if (isMounted) setIsLoading(false);
            });

        return () => {
            isMounted = false;
        };
    }, []);

    const calculatedEndsAt = useMemo(
        () => addDuration(config.starts_at, config.competition_type, config.duration_value),
        [config.competition_type, config.duration_value, config.starts_at]
    );

    const updateConfig = <K extends keyof TCompetitionAdminConfig>(key: K, value: TCompetitionAdminConfig[K]) => {
        setConfig(currentConfig => ({ ...currentConfig, [key]: value }));
    };

    const updatePrizeCount = (value: number) => {
        const nextCount = Math.min(Math.max(value, 1), 10);
        setConfig(currentConfig => ({
            ...currentConfig,
            prize_positions: nextCount,
            prizes: createDefaultPrizes(nextCount).map(defaultPrize => ({
                ...defaultPrize,
                ...(currentConfig.prizes.find(prize => prize.rank_position === defaultPrize.rank_position) || {}),
            })),
        }));
    };

    const updatePrize = (rankPosition: number, field: keyof TCompetitionPrize, value: string) => {
        setConfig(currentConfig => ({
            ...currentConfig,
            prizes: currentConfig.prizes.map(prize =>
                prize.rank_position === rankPosition
                    ? {
                          ...prize,
                          [field]: field === 'prize_amount' ? Number(value || 0) : value.toUpperCase(),
                      }
                    : prize
            ),
        }));
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        setIsSaving(true);

        try {
            const nextConfig = {
                ...config,
                ends_at: calculatedEndsAt,
                prizes: config.prizes.slice(0, config.prize_positions || 3),
            };
            const saved = await saveCompetitionAdminConfig(nextConfig);
            if (!saved) throw new Error('Competition save failed');

            setConfig(nextConfig);
            botNotification(localize('Competition settings saved successfully.'), undefined, { className: 'success-toast' });
        } catch (error) {
            console.error('Failed to save competition settings:', error);
            botNotification(localize('Failed to save competition settings.'), undefined, { className: 'error-toast' });
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) {
        return <div className='admin-management__loading'>{localize('Loading competition settings...')}</div>;
    }

    return (
        <div className='admin-competition'>
            <form className='admin-form' onSubmit={handleSave}>
                <div className='admin-form__section'>
                    <Text as='h2' size='m' weight='bold' className='admin-form__section-title'>
                        {localize('Competition Control')}
                    </Text>
                    <label className='admin-competition__toggle'>
                        <input
                            type='checkbox'
                            checked={config.feature_enabled}
                            onChange={event => updateConfig('feature_enabled', event.target.checked)}
                        />
                        <span>{localize('Enable competition feature')}</span>
                    </label>
                    <p className='admin-competition__note'>
                        {localize('Competitions stay hidden from live entry unless this switch is enabled. Demo accounts are always rejected.')}
                    </p>
                </div>

                <div className='admin-competition__grid'>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Title')}</Text>
                        <input
                            className='admin-login__input-field'
                            value={config.title}
                            onChange={event => updateConfig('title', event.target.value)}
                        />
                    </label>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Status')}</Text>
                        <select
                            className='admin-login__select'
                            value={config.status}
                            onChange={event => updateConfig('status', event.target.value as TCompetitionStatus)}
                        >
                            <option value='disabled'>{localize('Disabled')}</option>
                            <option value='scheduled'>{localize('Scheduled')}</option>
                            <option value='active'>{localize('Active')}</option>
                            <option value='closed'>{localize('Closed')}</option>
                            <option value='cancelled'>{localize('Cancelled')}</option>
                        </select>
                    </label>
                </div>

                <label className='admin-login__field'>
                    <Text size='xs' weight='bold'>{localize('Public description')}</Text>
                    <textarea
                        className='admin-login__textarea'
                        value={config.description}
                        onChange={event => updateConfig('description', event.target.value)}
                    />
                </label>

                <div className='admin-competition__grid admin-competition__grid--four'>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Type')}</Text>
                        <select
                            className='admin-login__select'
                            value={config.competition_type}
                            onChange={event => updateConfig('competition_type', event.target.value as TCompetitionUnit)}
                        >
                            <option value='hourly'>{localize('Hourly')}</option>
                            <option value='daily'>{localize('Daily')}</option>
                            <option value='weekly'>{localize('Weekly')}</option>
                            <option value='monthly'>{localize('Monthly')}</option>
                        </select>
                    </label>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Duration')}</Text>
                        <input
                            className='admin-login__input-field'
                            min='1'
                            type='number'
                            value={config.duration_value || 1}
                            onChange={event => updateConfig('duration_value', Math.max(1, Number(event.target.value || 1)))}
                        />
                    </label>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Starts')}</Text>
                        <input
                            className='admin-login__input-field'
                            type='datetime-local'
                            value={toDatetimeLocal(config.starts_at)}
                            onChange={event => updateConfig('starts_at', fromDatetimeLocal(event.target.value))}
                        />
                    </label>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Ends')}</Text>
                        <input className='admin-login__input-field' value={toDatetimeLocal(calculatedEndsAt)} disabled />
                    </label>
                </div>

                <div className='admin-form__section'>
                    <Text as='h3' size='s' weight='bold' className='admin-form__section-title'>
                        {localize('Prize Levels')}
                    </Text>
                    <label className='admin-login__field admin-competition__reward-count'>
                        <Text size='xs' weight='bold'>{localize('Reward places')}</Text>
                        <input
                            className='admin-login__input-field'
                            min='1'
                            max='10'
                            type='number'
                            value={config.prize_positions || 3}
                            onChange={event => updatePrizeCount(Number(event.target.value || 1))}
                        />
                    </label>
                    <div className='admin-competition__prizes'>
                        {config.prizes.map(prize => (
                            <div className='admin-competition__prize-row' key={prize.rank_position}>
                                <strong>{`${prize.rank_position}${localize(' place')}`}</strong>
                                <input
                                    className='admin-login__input-field'
                                    min='0'
                                    step='0.01'
                                    type='number'
                                    value={prize.prize_amount}
                                    onChange={event => updatePrize(prize.rank_position, 'prize_amount', event.target.value)}
                                />
                                <input
                                    className='admin-login__input-field'
                                    maxLength={6}
                                    value={prize.prize_currency}
                                    onChange={event => updatePrize(prize.rank_position, 'prize_currency', event.target.value)}
                                />
                            </div>
                        ))}
                    </div>
                </div>

                <div className='admin-competition__grid'>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Terms version')}</Text>
                        <input
                            className='admin-login__input-field'
                            value={config.terms_version || 'v1'}
                            onChange={event => updateConfig('terms_version', event.target.value)}
                        />
                    </label>
                    <label className='admin-login__field'>
                        <Text size='xs' weight='bold'>{localize('Account rule')}</Text>
                        <input className='admin-login__input-field' value={localize('Real accounts only')} disabled />
                    </label>
                </div>

                <label className='admin-login__field'>
                    <Text size='xs' weight='bold'>{localize('Terms and monitoring consent text')}</Text>
                    <textarea
                        className='admin-login__textarea admin-competition__terms'
                        value={config.terms_text}
                        onChange={event => updateConfig('terms_text', event.target.value)}
                    />
                </label>

                <div className='admin-form__actions'>
                    <Button primary type='submit' disabled={isSaving}>
                        {isSaving ? localize('Saving...') : localize('Save Competition Settings')}
                    </Button>
                </div>
            </form>
        </div>
    );
});

export default CompetitionManagement;
