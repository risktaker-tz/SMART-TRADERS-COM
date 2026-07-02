import React, { useEffect, useMemo, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { AlertCircle, CheckCircle2, Clock3, FileText, ShieldCheck, Trophy, UsersRound, X } from 'lucide-react';
import { botNotification } from '@/components/bot-notification/bot-notification';
import Button from '@/components/shared_ui/button';
import { useStore } from '@/hooks/useStore';
import {
    fetchCompetitionParticipantStatus,
    fetchPublicCompetitionLeaderboard,
    fetchPublicCompetitionSummary,
    registerCompetitionParticipant,
    syncCompetitionAccount,
    TCompetitionLeaderboardRow,
    TCompetitionParticipantSnapshot,
    TPublicCompetitionSummary,
} from '@/utils/supabase/competitions';
import { localize } from '@deriv-com/translations';
import './competition.scss';

const COUNTRIES = [
    { code: 'TZ', name: 'Tanzania', flag: '\uD83C\uDDF9\uD83C\uDDFF' },
    { code: 'KE', name: 'Kenya', flag: '\uD83C\uDDF0\uD83C\uDDEA' },
    { code: 'UG', name: 'Uganda', flag: '\uD83C\uDDFA\uD83C\uDDEC' },
    { code: 'RW', name: 'Rwanda', flag: '\uD83C\uDDF7\uD83C\uDDFC' },
    { code: 'NG', name: 'Nigeria', flag: '\uD83C\uDDF3\uD83C\uDDEC' },
    { code: 'GH', name: 'Ghana', flag: '\uD83C\uDDEC\uD83C\uDDED' },
    { code: 'ZA', name: 'South Africa', flag: '\uD83C\uDDFF\uD83C\uDDE6' },
    { code: 'IN', name: 'India', flag: '\uD83C\uDDEE\uD83C\uDDF3' },
    { code: 'PK', name: 'Pakistan', flag: '\uD83C\uDDF5\uD83C\uDDF0' },
    { code: 'BD', name: 'Bangladesh', flag: '\uD83C\uDDE7\uD83C\uDDE9' },
    { code: 'ID', name: 'Indonesia', flag: '\uD83C\uDDEE\uD83C\uDDE9' },
    { code: 'MY', name: 'Malaysia', flag: '\uD83C\uDDF2\uD83C\uDDFE' },
    { code: 'BR', name: 'Brazil', flag: '\uD83C\uDDE7\uD83C\uDDF7' },
    { code: 'US', name: 'United States', flag: '\uD83C\uDDFA\uD83C\uDDF8' },
    { code: 'GB', name: 'United Kingdom', flag: '\uD83C\uDDEC\uD83C\uDDE7' },
    { code: 'OTHER', name: 'Other', flag: '\uD83C\uDF10' },
];

const COMPETITION_TERMS = [
    'Competitions are strictly for real Deriv accounts. Demo accounts cannot join or receive rewards.',
    'Your starting balance is locked on your first qualifying real-account trade after joining.',
    'Rankings are based on percentage growth from the locked starting balance during the competition period.',
    'Deposits after the starting balance is locked will disqualify the entry to keep the competition fair.',
    'Withdrawals are allowed, but they reduce the account balance used for the growth calculation.',
    'Each participant must provide accurate contact details so rewards can be handled after results are reviewed.',
    'SMART TRADERS may review competition account activity to confirm fair participation and final rankings.',
    'A disqualified entry will show the reason, such as demo account usage, deposit after lock, or depleted account balance.',
];

const formatDate = (value?: string | null) => {
    if (!value) return localize('Not scheduled');
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return localize('Not scheduled');
    return date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
};

const getTimeRemaining = (endsAt?: string | null) => {
    if (!endsAt) return localize('Time will appear after launch');
    const remainingMs = new Date(endsAt).getTime() - Date.now();
    if (remainingMs <= 0) return localize('Competition closed');

    const hours = Math.floor(remainingMs / 3600000);
    const days = Math.floor(hours / 24);
    if (days > 0) return `${days}d ${hours % 24}h`;
    return `${hours}h ${Math.floor((remainingMs % 3600000) / 60000)}m`;
};

const isCompetitionVisible = (summary: TPublicCompetitionSummary) =>
    summary.feature_enabled && !['disabled', 'cancelled'].includes(summary.status);

const canRegisterForCompetition = (summary: TPublicCompetitionSummary) =>
    summary.feature_enabled && ['scheduled', 'active'].includes(summary.status) && Boolean(summary.id);

const getCompetitionStatusLabel = (summary: TPublicCompetitionSummary) => {
    if (summary.status === 'active') return localize('Live Competition');
    if (summary.status === 'scheduled') return localize('Registration Open');
    if (summary.status === 'closed') return localize('Competition Closed');
    return localize('Coming Soon');
};

const getCompetitionTimeLabel = (summary: TPublicCompetitionSummary) => {
    if (summary.status === 'scheduled') {
        return summary.starts_at ? `${localize('Starts')} ${formatDate(summary.starts_at)}` : localize('Start time coming soon');
    }
    if (summary.status === 'closed') return localize('Competition closed');
    return getTimeRemaining(summary.ends_at);
};

const getCompetitionTimeCaption = (summary: TPublicCompetitionSummary) => {
    if (summary.status === 'scheduled') return localize('Start time');
    if (summary.status === 'closed') return localize('Status');
    return localize('Remaining');
};

const getJoinTitle = (summary: TPublicCompetitionSummary) => {
    if (canRegisterForCompetition(summary)) {
        return summary.status === 'scheduled' ? localize('Register Before Start') : localize('Join Competition');
    }
    return localize('Registration closed');
};

const getJoinButtonText = (summary: TPublicCompetitionSummary, isSubmitting: boolean) => {
    if (isSubmitting) return localize('Joining...');
    if (summary.status === 'scheduled') return localize('Register Now');
    if (summary.status === 'active') return localize('Join Now');
    return localize('Registration Closed');
};

const Competition = observer(() => {
    const { client } = useStore();
    const [summary, setSummary] = useState<TPublicCompetitionSummary | null>(null);
    const [leaderboard, setLeaderboard] = useState<TCompetitionLeaderboardRow[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isTermsOpen, setIsTermsOpen] = useState(false);
    const [participantStatus, setParticipantStatus] = useState<TCompetitionParticipantSnapshot | null>(null);
    const [form, setForm] = useState({
        display_name: '',
        email: '',
        phone: '',
        country_code: 'TZ',
        trading_account_number: '',
        terms_accepted: false,
    });

    const loginid = (client as { loginid?: string }).loginid || '';
    const currency = client.getCurrency?.() || (client as { currency?: string }).currency || 'USD';
    const isLoggedIn = Boolean((client as { is_logged_in?: boolean }).is_logged_in || loginid);
    const isDemoAccount = Boolean((client as { is_virtual?: boolean }).is_virtual || loginid.toUpperCase().startsWith('VR'));
    const selectedCountry = COUNTRIES.find(country => country.code === form.country_code) || COUNTRIES[0];

    useEffect(() => {
        let isMounted = true;

        const loadCompetition = async () => {
            const loadedSummary = await fetchPublicCompetitionSummary();
            const loadedLeaderboard = await fetchPublicCompetitionLeaderboard(loadedSummary.id);

            if (isMounted) {
                setSummary(loadedSummary);
                setLeaderboard(loadedLeaderboard);
                setIsLoading(false);
            }
        };

        loadCompetition().catch(error => {
            console.error('Failed to load competition:', error);
            if (isMounted) setIsLoading(false);
        });

        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        let isMounted = true;

        if (!summary?.id || !loginid) {
            setParticipantStatus(null);
            return () => {
                isMounted = false;
            };
        }

        const loadParticipantStatus = () => {
            fetchCompetitionParticipantStatus(summary.id, loginid).then(status => {
                if (isMounted) setParticipantStatus(status);
            });
        };

        loadParticipantStatus();
        const refreshTimer = window.setInterval(loadParticipantStatus, 30000);

        return () => {
            isMounted = false;
            window.clearInterval(refreshTimer);
        };
    }, [loginid, summary?.id]);

    const topPrize = useMemo(() => {
        const firstPrize = summary?.prizes?.find(prize => prize.rank_position === 1);
        if (!firstPrize || firstPrize.prize_amount <= 0) return localize('Prize details coming soon');
        return `${firstPrize.prize_amount.toLocaleString()} ${firstPrize.prize_currency}`;
    }, [summary?.prizes]);

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!summary?.id) return;

        if (!canRegisterForCompetition(summary)) {
            botNotification(localize('Registration is not open for this competition.'), undefined, {
                className: 'error-toast',
            });
            return;
        }

        if (!isLoggedIn) {
            botNotification(localize('Please log in with your Deriv real account before joining.'), undefined, {
                className: 'error-toast',
            });
            return;
        }

        if (isDemoAccount) {
            botNotification(localize('This is a demo account. Competitions are only available for real Deriv accounts.'), undefined, {
                className: 'error-toast',
            });
            return;
        }

        if (!form.terms_accepted) {
            botNotification(localize('Please accept the competition terms before joining.'), undefined, {
                className: 'error-toast',
            });
            return;
        }

        setIsSubmitting(true);
        const result = await registerCompetitionParticipant({
            competition_id: summary.id,
            display_name: form.display_name.trim(),
            email: form.email.trim(),
            phone: form.phone.trim(),
            country_code: selectedCountry.code,
            country_name: selectedCountry.name,
            trading_account_number: form.trading_account_number.trim(),
            deriv_loginid: loginid,
            account_currency: currency,
            account_type: 'real',
            terms_version: summary.terms_version || 'v1',
        });

        if (result.success) {
            if (result.participant) {
                setParticipantStatus(result.participant);
            } else {
                setParticipantStatus({
                    id: result.participant_id,
                    status: 'pending_start_balance',
                    status_label: localize('Joined'),
                    message: localize(
                        'You have joined. Your starting balance will lock on your first qualifying real-account trade.'
                    ),
                    growth_percent: 0,
                });
            }

            const token = typeof client.getToken === 'function' ? client.getToken(loginid) : '';
            if (token) {
                const syncResult = await syncCompetitionAccount(token, loginid);
                if (syncResult.participant) setParticipantStatus(syncResult.participant);
                const loadedLeaderboard = await fetchPublicCompetitionLeaderboard(summary.id);
                setLeaderboard(loadedLeaderboard);
            }
        } else if (result.participant) {
            setParticipantStatus(result.participant);
        }

        setIsSubmitting(false);

        botNotification(result.message || localize(result.success ? 'Competition signup complete.' : 'Competition signup failed.'), undefined, {
            className: result.success ? 'success-toast' : 'error-toast',
        });
    };

    if (isLoading) {
        return <div className='competition-page competition-page--center'>{localize('Loading competition...')}</div>;
    }

    if (!summary || !isCompetitionVisible(summary)) {
        return (
            <section className='competition-page competition-page--center'>
                <div className='competition-empty'>
                    <Trophy size={42} />
                    <h1>{localize('Competitions are currently closed')}</h1>
                    <p>
                        {localize(
                            'We are preparing the next trading challenge. Once it is launched, you will be able to join here, track your ranking, and compete for available rewards.'
                        )}
                    </p>
                </div>
            </section>
        );
    }

    return (
        <section className='competition-page'>
            <div className='competition-hero'>
                <div>
                    <span className='competition-hero__status'>{getCompetitionStatusLabel(summary)}</span>
                    <h1>{summary.title}</h1>
                    <p>{summary.description}</p>
                </div>
                <div className='competition-hero__stats'>
                    <div>
                        <Trophy size={22} />
                        <strong>{topPrize}</strong>
                        <span>{localize('Top reward')}</span>
                    </div>
                    <div>
                        <Clock3 size={22} />
                        <strong>{getCompetitionTimeLabel(summary)}</strong>
                        <span>{getCompetitionTimeCaption(summary)}</span>
                    </div>
                    <div>
                        <ShieldCheck size={22} />
                        <strong>{localize('Real only')}</strong>
                        <span>{localize('Demo blocked')}</span>
                    </div>
                </div>
            </div>

            <div className='competition-page__grid'>
                <form className='competition-card competition-signup' onSubmit={handleSubmit}>
                    <div className='competition-card__header'>
                        <UsersRound size={22} />
                        <div>
                            <h2>{getJoinTitle(summary)}</h2>
                            <p>{localize('Your starting balance locks on your first qualifying real-account trade.')}</p>
                        </div>
                    </div>

                    {canRegisterForCompetition(summary) && isDemoAccount && (
                        <div className='competition-warning'>
                            {localize(
                                'This account is a demo account. Competitions are only available for real Deriv accounts, so this entry cannot be accepted.'
                            )}
                        </div>
                    )}

                    {participantStatus && participantStatus.status !== 'not_joined' && (
                        <div className={`competition-status competition-status--${participantStatus.status}`}>
                            {participantStatus.status === 'disqualified' ? (
                                <AlertCircle size={20} />
                            ) : (
                                <CheckCircle2 size={20} />
                            )}
                            <div>
                                <strong>{participantStatus.status_label}</strong>
                                <p>{participantStatus.message}</p>
                                {participantStatus.status === 'disqualified' && participantStatus.disqualification_reason && (
                                    <small>{`${localize('Reason')}: ${participantStatus.disqualification_reason}`}</small>
                                )}
                                {participantStatus.status !== 'disqualified' &&
                                    typeof participantStatus.growth_percent === 'number' && (
                                        <small>{`${localize('Current growth')}: ${participantStatus.growth_percent.toFixed(2)}%`}</small>
                                    )}
                            </div>
                        </div>
                    )}

                    <div className='competition-signup__fields'>
                        <input
                            required
                            placeholder={localize('Name')}
                            value={form.display_name}
                            onChange={event => setForm(current => ({ ...current, display_name: event.target.value }))}
                        />
                        <input
                            required
                            placeholder={localize('Email')}
                            type='email'
                            value={form.email}
                            onChange={event => setForm(current => ({ ...current, email: event.target.value }))}
                        />
                        <input
                            required
                            placeholder={localize('Phone number')}
                            value={form.phone}
                            onChange={event => setForm(current => ({ ...current, phone: event.target.value }))}
                        />
                        <select
                            value={form.country_code}
                            onChange={event => setForm(current => ({ ...current, country_code: event.target.value }))}
                        >
                            {COUNTRIES.map(country => (
                                <option value={country.code} key={country.code}>
                                    {`${country.flag} ${country.name}`}
                                </option>
                            ))}
                        </select>
                        <input
                            placeholder={localize('Trading account number (optional)')}
                            value={form.trading_account_number}
                            onChange={event =>
                                setForm(current => ({ ...current, trading_account_number: event.target.value }))
                            }
                        />
                    </div>

                    <label className='competition-signup__terms'>
                        <input
                            type='checkbox'
                            checked={form.terms_accepted}
                            onChange={event => setForm(current => ({ ...current, terms_accepted: event.target.checked }))}
                        />
                        <span className='competition-signup__checkbox' aria-hidden='true' />
                        <span>
                            {localize('I have read and accept the')}{' '}
                            <button
                            type='button'
                            className='competition-signup__terms-link'
                            onClick={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                setIsTermsOpen(true);
                            }}
                        >
                                {localize('competition terms and conditions')}
                            </button>
                            {localize(', including real-account participation and fair ranking review.')}
                        </span>
                    </label>

                    <Button
                        primary
                        type='submit'
                        disabled={!canRegisterForCompetition(summary) || isSubmitting}
                    >
                        {getJoinButtonText(summary, isSubmitting)}
                    </Button>
                </form>

                <div className='competition-card'>
                    <div className='competition-card__header'>
                        <Trophy size={22} />
                        <div>
                            <h2>{localize('Leaderboard')}</h2>
                            <p>{localize('Rankings show growth percentage only. Contact details stay private.')}</p>
                        </div>
                    </div>
                    {leaderboard.length === 0 ? (
                        <div className='competition-leaderboard__empty'>
                            {localize('Leaderboard will appear after qualified real-account trades are recorded.')}
                        </div>
                    ) : (
                        <div className='competition-leaderboard'>
                            {leaderboard.map(row => (
                                <div className='competition-leaderboard__row' key={`${row.rank_position}-${row.display_name}`}>
                                    <strong>{`#${row.rank_position}`}</strong>
                                    <span>{`${row.display_name} - ${row.country_code}`}</span>
                                    <b>{`${Number(row.growth_percent).toFixed(2)}%`}</b>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {isTermsOpen && (
                <div className='competition-terms-modal' role='dialog' aria-modal='true' aria-labelledby='competition-terms-title'>
                    <div className='competition-terms-modal__panel'>
                        <div className='competition-terms-modal__header'>
                            <FileText size={22} />
                            <h2 id='competition-terms-title'>{localize('Competition Terms and Conditions')}</h2>
                            <button type='button' aria-label={localize('Close terms')} onClick={() => setIsTermsOpen(false)}>
                                <X size={20} />
                            </button>
                        </div>
                        <ol>
                            {COMPETITION_TERMS.map(term => (
                                <li key={term}>{localize(term)}</li>
                            ))}
                        </ol>
                        <div className='competition-terms-modal__actions'>
                            <Button secondary type='button' onClick={() => setIsTermsOpen(false)}>
                                {localize('Back to Form')}
                            </Button>
                            <Button
                                primary
                                type='button'
                                onClick={() => {
                                    setForm(current => ({ ...current, terms_accepted: true }));
                                    setIsTermsOpen(false);
                                }}
                            >
                                {localize('Accept Terms')}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            <div className='competition-card competition-rules'>
                <h2>{localize('Competition Rules')}</h2>
                <div>
                    <p>{localize('Strictly real Deriv accounts only. Demo accounts cannot join.')}</p>
                    <p>{localize('Rankings are based on percentage growth from your locked starting balance.')}</p>
                    <p>{localize('Deposits after starting balance lock cause automatic disqualification.')}</p>
                    <p>{localize('Withdrawals are allowed and reduce the growth percentage accordingly.')}</p>
                </div>
            </div>
        </section>
    );
});

export default Competition;
