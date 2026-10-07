import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import {
    type CopierJournalSummaryResponse,
    type CopyTradingJournalAggregate,
    type CopyTradingSubscription,
    exportCopierJournal,
    getCopierJournalSummary,
    listCopierJournalEntries,
} from '@/services/copy-trading-service';
import { Localize, localize } from '@deriv-com/translations';
import CopyTradingCollapsibleCard from './copy-trading-collapsible-card';
import {
    aggregateStats,
    downloadJournalCsv,
    formatProfitChips,
    JournalEntriesList,
    journalFileName,
    mergeCounters,
    winRateLabel,
} from './journal-shared';

const JOURNAL_RESYNC_DELAY_MS = 8000;

interface CopierJournalProps {
    /** The traders this account copies — used only to map profile ids to
     * the copier's own editable labels. */
    copying: CopyTradingSubscription[];
}

interface TraderStats {
    copied: number;
    failed: number;
    won: number;
    lost: number;
    profitByCurrency: Record<string, number>;
}

/** One copied trader's card — its own paginated records, loaded lazily
 * while the card is unfolded. Hooks live here (never inside a map). */
const TraderJournalCard = ({
    traderProfileId,
    name,
    stats,
}: {
    traderProfileId: string;
    name: string;
    stats: TraderStats;
}) => {
    const profitChips = formatProfitChips(stats.profitByCurrency);
    const profitTotal = Object.values(stats.profitByCurrency).reduce((sum, value) => sum + value, 0);
    const fetchPage = useCallback(
        (limit: number, offset: number) =>
            listCopierJournalEntries(limit, offset, { traderProfileId }).then(
                pageResponse => pageResponse.entries || []
            ),
        [traderProfileId]
    );
    return (
        <CopyTradingCollapsibleCard
            title={<Localize i18n_default_text='Trades from {{name}}' values={{ name }} />}
            ariaLabel={`Journal for trades from ${name}`}
            persistenceKey={`copier-journal:trader:${traderProfileId}`}
            headerSummary={
                <>
                    <span className='copy-trading__fold-chip'>
                        <Localize
                            i18n_default_text='{{copied}} copied · {{won}}W · {{lost}}L · {{rate}}'
                            values={{
                                copied: stats.copied,
                                won: stats.won,
                                lost: stats.lost,
                                rate: winRateLabel(stats.won, stats.lost),
                            }}
                        />
                    </span>
                    {profitChips && (
                        <span
                            className={classNames('copy-trading__fold-chip', {
                                'copy-trading__fold-chip--positive': profitTotal >= 0,
                                'copy-trading__fold-chip--negative': profitTotal < 0,
                            })}
                        >
                            {profitChips}
                        </span>
                    )}
                </>
            }
        >
            <JournalEntriesList fetchPage={fetchPage} />
        </CopyTradingCollapsibleCard>
    );
};

/**
 * The COPIER's own activity journal — what actually happened on this
 * account for every trade copied from every trader, one card per activity
 * control, all cards folded by default. Data is read-only for the copier
 * (the rows belong to the traders' journals): their identity comes from
 * their signed-in token, so no other copier's rows are ever reachable.
 */
const CopierJournal = ({ copying }: CopierJournalProps) => {
    const [response, setResponse] = useState<CopierJournalSummaryResponse | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState('');
    const [schemaPending, setSchemaPending] = useState(false);

    const resyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const traderNameById = useMemo(() => {
        const map = new Map<string, string>();
        (copying || []).forEach(subscription => {
            if (subscription.trader_profile_id)
                map.set(subscription.trader_profile_id, subscription.trader_name || subscription.trader_code || '');
        });
        return map;
    }, [copying]);

    const loadSummary = useCallback(async (): Promise<CopierJournalSummaryResponse | null> => {
        try {
            const summaryResponse = await getCopierJournalSummary();
            setResponse(summaryResponse);
            setSchemaPending(summaryResponse.unavailable === true);
            return summaryResponse;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The activity journal could not be loaded.'));
            return null;
        }
    }, []);

    useEffect(() => {
        setError('');
        setSchemaPending(false);
        setIsLoading(true);
        void (async () => {
            const summaryResponse = await loadSummary();
            setIsLoading(false);
            if (summaryResponse && !summaryResponse.unavailable && !resyncTimer.current) {
                // Settled outcomes land lazily; one bounded follow-up.
                resyncTimer.current = setTimeout(() => {
                    resyncTimer.current = null;
                    void loadSummary();
                }, JOURNAL_RESYNC_DELAY_MS);
            }
        })();
        return () => {
            if (resyncTimer.current) {
                clearTimeout(resyncTimer.current);
                resyncTimer.current = null;
            }
        };
    }, [loadSummary]);

    const summary = response?.summary;
    const overallStats = useMemo(() => aggregateStats(summary?.overall || []), [summary]);
    const overallProfitLabel = formatProfitChips(overallStats.profitByCurrency);
    const overallProfitTotal = Object.values(overallStats.profitByCurrency).reduce((sum, value) => sum + value, 0);

    const traderRows = useMemo(() => {
        const map = new Map<
            string,
            { copied: number; failed: number; won: number; lost: number; profitByCurrency: Record<string, number> }
        >();
        (summary?.by_trader || []).forEach(row => {
            const key = String(row.trader_profile_id || '—');
            const existing =
                map.get(key) ||
                { copied: 0, failed: 0, won: 0, lost: 0, profitByCurrency: {} as Record<string, number> };
            mergeCounters(existing, aggregateStats([row as CopyTradingJournalAggregate]));
            map.set(key, existing);
        });
        return [...map.entries()];
    }, [summary]);

    const contractTypeRows = useMemo(() => {
        const map = new Map<
            string,
            { copied: number; failed: number; won: number; lost: number; profitByCurrency: Record<string, number> }
        >();
        (summary?.by_contract_type || []).forEach(row => {
            const key = String(row.contract_type || '—');
            const existing =
                map.get(key) ||
                { copied: 0, failed: 0, won: 0, lost: 0, profitByCurrency: {} as Record<string, number> };
            mergeCounters(existing, aggregateStats([row as CopyTradingJournalAggregate]));
            map.set(key, existing);
        });
        return [...map.entries()].sort((a, b) => b[1].copied - a[1].copied);
    }, [summary]);

    const hasAnyData = overallStats.copied > 0 || overallStats.failed > 0 || traderRows.length > 0;

    const handleDownload = async () => {
        setIsBusy(true);
        setError('');
        try {
            await downloadJournalCsv(
                () => exportCopierJournal().then(exportResponse => exportResponse.entries || []),
                journalFileName('copy-trading-copier-journal')
            );
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The journal could not be exported.'));
        } finally {
            setIsBusy(false);
        }
    };

    const recordsFetchPage = useCallback(
        (limit: number, offset: number) => listCopierJournalEntries(limit, offset).then(r => r.entries || []),
        []
    );

    return (
        <section className='copy-trading__section'>
            <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                <Localize i18n_default_text='Activity journal' />
            </Text>

            <Text as='p' size='xs' className='copy-trading__muted'>
                <Localize i18n_default_text="What actually happened on this account for every copied trade — one card per activity, folded until you open it. Traders you copy record this journal for their own copy accounts; your token never appears in it." />
            </Text>

            {schemaPending && !error && (
                <Text as='p' size='xs' className='copy-trading__muted'>
                    <Localize i18n_default_text='The activity journal is waiting for its database update (migration 027).' />
                </Text>
            )}

            {error && (
                <Text as='p' size='xs' className='copy-trading__error'>
                    {error}
                </Text>
            )}

            {isLoading ? (
                <div className='copy-trading__empty'>
                    <Text as='p' size='xs' className='copy-trading__empty-text'>
                        <Localize i18n_default_text='Loading the activity journal…' />
                    </Text>
                </div>
            ) : !hasAnyData ? (
                <div className='copy-trading__empty'>
                    <Text as='p' size='xs' className='copy-trading__empty-text'>
                        <Localize i18n_default_text='No copied trades recorded yet. Every trade copied to this account appears here with its outcome.' />
                    </Text>
                </div>
            ) : (
                <>
                    <CopyTradingCollapsibleCard
                        title={<Localize i18n_default_text='Overview' />}
                        ariaLabel='Copier journal overview'
                        persistenceKey='copier-journal:overview'
                        headerSummary={
                            <>
                                <span className='copy-trading__fold-chip'>
                                    {overallStats.copied} <Localize i18n_default_text='copied' />
                                </span>
                                <span className='copy-trading__fold-chip'>
                                    {overallStats.won}W · {overallStats.lost}L
                                </span>
                                <span
                                    className={classNames('copy-trading__fold-chip', {
                                        'copy-trading__fold-chip--positive': overallProfitTotal >= 0,
                                        'copy-trading__fold-chip--negative': overallProfitTotal < 0,
                                    })}
                                >
                                    {overallProfitLabel || '—'}
                                </span>
                            </>
                        }
                    >
                        <div className='copy-trading__journal-strip'>
                            <span className='copy-trading__journal-stat'>
                                <Text as='span' size='xs' className='copy-trading__muted'>
                                    <Localize i18n_default_text='Copied' />
                                </Text>
                                <Text as='strong' size='xs'>
                                    {overallStats.copied}
                                </Text>
                            </span>
                            <span className='copy-trading__journal-stat'>
                                <Text as='span' size='xs' className='copy-trading__muted'>
                                    <Localize i18n_default_text='Failed' />
                                </Text>
                                <Text as='strong' size='xs'>
                                    {overallStats.failed}
                                </Text>
                            </span>
                            <span className='copy-trading__journal-stat'>
                                <Text as='span' size='xs' className='copy-trading__muted'>
                                    <Localize i18n_default_text='Won' />
                                </Text>
                                <Text as='strong' size='xs'>
                                    {overallStats.won}
                                </Text>
                            </span>
                            <span className='copy-trading__journal-stat'>
                                <Text as='span' size='xs' className='copy-trading__muted'>
                                    <Localize i18n_default_text='Lost' />
                                </Text>
                                <Text as='strong' size='xs'>
                                    {overallStats.lost}
                                </Text>
                            </span>
                            <span className='copy-trading__journal-stat'>
                                <Text as='span' size='xs' className='copy-trading__muted'>
                                    <Localize i18n_default_text='Win rate' />
                                </Text>
                                <Text as='strong' size='xs'>
                                    {winRateLabel(overallStats.won, overallStats.lost)}
                                </Text>
                            </span>
                            <span className='copy-trading__journal-stat'>
                                <Text as='span' size='xs' className='copy-trading__muted'>
                                    <Localize i18n_default_text='Total P/L' />
                                </Text>
                                <Text
                                    as='strong'
                                    size='xs'
                                    className={
                                        overallProfitTotal >= 0
                                            ? 'copy-trading__journal-profit--positive'
                                            : 'copy-trading__journal-profit--negative'
                                    }
                                >
                                    {overallProfitLabel || '—'}
                                </Text>
                            </span>
                        </div>
                    </CopyTradingCollapsibleCard>

                    {traderRows.map(([traderProfileId, stats]) => (
                        <TraderJournalCard
                            key={traderProfileId}
                            traderProfileId={traderProfileId}
                            name={traderNameById.get(traderProfileId) || localize('Trader')}
                            stats={stats}
                        />
                    ))}

                    {contractTypeRows.length > 0 && (
                        <CopyTradingCollapsibleCard
                            title={<Localize i18n_default_text='Performance by contract type' />}
                            ariaLabel='Performance by contract type'
                            persistenceKey='copier-journal:contract-types'
                            headerSummary={
                                <span className='copy-trading__fold-chip'>
                                    {contractTypeRows.length} <Localize i18n_default_text='contract types' />
                                </span>
                            }
                        >
                            <div className='copy-trading__relationship-list'>
                                {contractTypeRows.map(([contractType, stats]) => {
                                    const profitChips = formatProfitChips(stats.profitByCurrency);
                                    return (
                                        <div className='copy-trading__relationship' key={contractType}>
                                            <div>
                                                <Text as='strong' size='xs'>
                                                    {contractType}
                                                </Text>
                                                <Text as='p' size='xs' className='copy-trading__muted'>
                                                    <Localize
                                                        i18n_default_text='{{copied}} copied · {{failed}} failed'
                                                        values={{ copied: stats.copied, failed: stats.failed }}
                                                    />
                                                </Text>
                                            </div>
                                            <div className='copy-trading__relationship-actions'>
                                                <Text as='span' size='xs'>
                                                    <Localize
                                                        i18n_default_text='{{won}}W · {{lost}}L · {{rate}}'
                                                        values={{
                                                            won: stats.won,
                                                            lost: stats.lost,
                                                            rate: winRateLabel(stats.won, stats.lost),
                                                        }}
                                                    />
                                                </Text>
                                                {profitChips && <Text as='span' size='xs'>{profitChips}</Text>}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </CopyTradingCollapsibleCard>
                    )}

                    <CopyTradingCollapsibleCard
                        title={<Localize i18n_default_text='Journal records' />}
                        ariaLabel='Copier journal records'
                        persistenceKey='copier-journal:records'
                        headerSummary={
                            <span className='copy-trading__fold-chip'>
                                <Localize i18n_default_text='paginated · most recent first' />
                            </span>
                        }
                    >
                        <JournalEntriesList fetchPage={recordsFetchPage} />
                    </CopyTradingCollapsibleCard>

                    <CopyTradingCollapsibleCard
                        title={<Localize i18n_default_text='Download CSV' />}
                        ariaLabel='Download copier journal CSV'
                        persistenceKey='copier-journal:download'
                        headerSummary={
                            <span className='copy-trading__fold-chip'>
                                <Localize i18n_default_text='bounded download · rate limited' />
                            </span>
                        }
                    >
                        <Text as='p' size='xs' className='copy-trading__muted'>
                            <Localize i18n_default_text='Downloads are capped at the most recent 2,000 records within the selected window and rate-limited server-side, so they stay harmless at any platform scale. Nothing is stored on the server.' />
                        </Text>
                        <div className='copy-trading__account-journal-actions'>
                            <Button
                                text={localize('Download CSV')}
                                onClick={() => void handleDownload()}
                                is_loading={isBusy}
                                is_disabled={isBusy}
                                secondary
                            />
                        </div>
                    </CopyTradingCollapsibleCard>
                </>
            )}
        </section>
    );
};

export default CopierJournal;
