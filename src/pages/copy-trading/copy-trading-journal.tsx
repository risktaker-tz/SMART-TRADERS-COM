import { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import {
    type CopyTradingCopierCredential,
    type CopyTradingJournalAggregate,
    type CopyTradingJournalEntry,
    type CopyTradingJournalSummary,
    type CopyTradingJournalSummaryResponse,
    deleteCopyTradingJournal,
    exportCopyTradingJournal,
    getCopyTradingJournalSummary,
    listCopyTradingJournalEntries,
} from '@/services/copy-trading-service';
import { Localize, localize } from '@deriv-com/translations';

type JournalFilter = 'all' | 'demo' | 'real';

const JOURNAL_PAGE_SIZE = 15;
const JOURNAL_RESYNC_DELAY_MS = 8000;

/** Stable short identifier matching the Copy accounts list. */
const stableAccountTag = (id: string) =>
    `CA-${String(id || '')
        .replace(/-/g, '')
        .slice(0, 6)
        .toUpperCase()}`;

const formatAmount = (value: number | null | undefined) =>
    Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

/** Signed, per-currency P/L chips: "+15.50 USD · −2.00 EUR". */
const formatProfitChips = (profitByCurrency: Record<string, number>) => {
    const currencies = Object.keys(profitByCurrency).filter(
        currency => Math.abs(profitByCurrency[currency]) > 0.0000001
    );
    if (!currencies.length) return '';
    return currencies
        .sort()
        .map(currency => `${profitByCurrency[currency] >= 0 ? '+' : '−'}${formatAmount(Math.abs(profitByCurrency[currency]))} ${currency}`)
        .join(' · ');
};

const winRateLabel = (won: number, lost: number) => {
    const settled = won + lost;
    if (!settled) return '—';
    return `${((won / settled) * 100).toFixed(1)}%`;
};

const entryTimeLabel = (createdAt: string) => {
    const moment = new Date(createdAt);
    if (!Number.isFinite(moment.getTime())) return '';
    return moment.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
};

const outcomeLabel = (entry: CopyTradingJournalEntry) => {
    if (entry.status === 'failed') return localize('Copy failed');
    if (entry.outcome === 'won') return localize('Won');
    if (entry.outcome === 'lost') return localize('Lost');
    return localize('Open');
};

const outcomeTone = (entry: CopyTradingJournalEntry) => {
    if (entry.status === 'failed') return 'failed';
    if (entry.outcome === 'won') return 'success';
    if (entry.outcome === 'lost') return 'failed';
    return 'neutral';
};

/** Sum an aggregate list into counters + per-currency P/L. */
const aggregateStats = (rows: CopyTradingJournalAggregate[]) => {
    let copied = 0;
    let failed = 0;
    let won = 0;
    let lost = 0;
    const profitByCurrency: Record<string, number> = {};
    (rows || []).forEach(row => {
        copied += Number(row.copied) || 0;
        failed += Number(row.failed) || 0;
        won += Number(row.won) || 0;
        lost += Number(row.lost) || 0;
        const currency = String(row.currency || '').toUpperCase();
        if (currency) profitByCurrency[currency] = (profitByCurrency[currency] || 0) + (Number(row.profit) || 0);
    });
    return { copied, failed, won, lost, profitByCurrency };
};

const CSV_COLUMNS: Array<{ header: string; value: (entry: CopyTradingJournalEntry) => string | number }> = [
    { header: 'copied_at', value: entry => entry.created_at },
    { header: 'copy_account', value: entry => entry.copier_loginid },
    { header: 'account_type', value: entry => entry.copier_account_type },
    { header: 'account_currency', value: entry => entry.copier_currency },
    { header: 'contract_type', value: entry => entry.contract_type },
    { header: 'symbol', value: entry => entry.symbol },
    { header: 'status', value: entry => entry.status },
    { header: 'outcome', value: entry => entry.outcome },
    { header: 'stake', value: entry => entry.stake ?? '' },
    { header: 'buy_price', value: entry => entry.buy_price ?? '' },
    { header: 'profit', value: entry => entry.profit ?? '' },
    { header: 'payout', value: entry => entry.payout ?? '' },
    { header: 'settled_at', value: entry => entry.settled_at ?? '' },
    { header: 'contract_id', value: entry => entry.contract_id },
    { header: 'transaction_id', value: entry => entry.transaction_id },
    { header: 'source_transaction_id', value: entry => entry.source_transaction_id },
    { header: 'error_code', value: entry => entry.error_code },
    { header: 'error_message', value: entry => entry.error_message },
];

const csvEscape = (value: string | number) => {
    const text = String(value ?? '');
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Client-side CSV build — the server stores/streams nothing. */
const buildJournalCsv = (entries: CopyTradingJournalEntry[]) => {
    const header = CSV_COLUMNS.map(column => column.header).join(',');
    const rows = entries.map(entry => CSV_COLUMNS.map(column => csvEscape(column.value(entry))).join(','));
    return [`\uFEFF${header}`, ...rows].join('\r\n');
};

const downloadTimestamp = () => new Date().toISOString().slice(0, 10);

interface CopyTradingJournalProps {
    credentials: CopyTradingCopierCredential[];
}

/**
 * Signal-provider activity journal: one independent, per-copy-account view
 * (copied trades, wins, losses, win rate, P/L, per contract type) plus an
 * aggregated view across all copy accounts — demo and real activity always
 * distinguishable. Reporting is lightweight: aggregates come pre-computed
 * from the database, entries are paginated, export is a single bounded read
 * turned into CSV client-side, and deletion touches historical journal rows
 * only — never authorizations, credentials, or relationships.
 */
const CopyTradingJournal = ({ credentials }: CopyTradingJournalProps) => {
    const [filter, setFilter] = useState<JournalFilter>('all');
    const [selectedLoginid, setSelectedLoginid] = useState('');
    const [summary, setSummary] = useState<CopyTradingJournalSummary | null>(null);
    const [syncedAt, setSyncedAt] = useState<string | null>(null);
    const [entries, setEntries] = useState<CopyTradingJournalEntry[]>([]);
    const [entriesOffset, setEntriesOffset] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState('');
    const [schemaPending, setSchemaPending] = useState(false);

    const resyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const scopeRef = useRef({ filter, selectedLoginid });
    scopeRef.current = { filter, selectedLoginid };

    const accountType = filter === 'all' ? undefined : filter;
    const selectedCredential = credentials.find(credential => credential.copier_loginid === selectedLoginid);
    const scopeLoginid = selectedLoginid || undefined;

    const loadSummary = useCallback(async (): Promise<CopyTradingJournalSummaryResponse | null> => {
        try {
            const response = await getCopyTradingJournalSummary({
                ...(accountType ? { account_type: accountType } : {}),
                ...(scopeLoginid ? { copier_loginid: scopeLoginid } : {}),
            });
            setSummary(response.summary);
            setSyncedAt(response.synced_at);
            setSchemaPending(response.unavailable === true);
            return response;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The activity journal could not be loaded.'));
            return null;
        }
    }, [accountType, scopeLoginid]);

    const loadEntries = useCallback(
        async (offset: number, append: boolean) => {
            try {
                const { entries: nextEntries } = await listCopyTradingJournalEntries(
                    {
                        ...(accountType ? { account_type: accountType } : {}),
                        ...(scopeLoginid ? { copier_loginid: scopeLoginid } : {}),
                    },
                    JOURNAL_PAGE_SIZE,
                    offset
                );
                setEntries(previous => (append ? [...previous, ...nextEntries] : nextEntries));
                setEntriesOffset(offset + nextEntries.length);
                setHasMore(nextEntries.length === JOURNAL_PAGE_SIZE);
            } catch (reason) {
                setError(reason instanceof Error ? reason.message : localize('The activity journal could not be loaded.'));
            }
        },
        [accountType, scopeLoginid]
    );

    const refresh = useCallback(async () => {
        setError('');
        setSchemaPending(false);
        setIsLoading(true);
        const [response] = await Promise.all([loadSummary(), loadEntries(0, false)]);
        setIsLoading(false);
        // Settled outcomes arrive lazily (cooldown-gated) — one bounded
        // follow-up while this view stays open, never a polling loop.
        if (response && response.pending > 0 && !resyncTimer.current) {
            resyncTimer.current = setTimeout(() => {
                resyncTimer.current = null;
                void loadSummary();
            }, JOURNAL_RESYNC_DELAY_MS);
        }
    }, [loadSummary, loadEntries]);

    useEffect(() => {
        void refresh();
        return () => {
            if (resyncTimer.current) {
                clearTimeout(resyncTimer.current);
                resyncTimer.current = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filter, selectedLoginid]);

    const loadMore = async () => {
        setIsBusy(true);
        await loadEntries(entriesOffset, true);
        setIsBusy(false);
    };

    const exportCsv = async () => {
        setIsBusy(true);
        setError('');
        try {
            const { entries: exportEntries } = await exportCopyTradingJournal({
                ...(accountType ? { account_type: accountType } : {}),
                ...(scopeLoginid ? { copier_loginid: scopeLoginid } : {}),
            });
            if (!exportEntries.length) {
                setError(localize('There are no journal records to download for this view yet.'));
                return;
            }
            const blob = new Blob([buildJournalCsv(exportEntries)], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `copy-trading-journal-${downloadTimestamp()}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The journal could not be exported.'));
        } finally {
            setIsBusy(false);
        }
    };

    const clearJournal = async () => {
        const confirmMessage = selectedCredential
            ? localize(
                  'Remove every journal record for copy account {{account}}? Only historical activity is deleted — the copy connection, its authorization, and credentials are not touched.',
                  { account: selectedCredential.copier_loginid }
              )
            : localize(
                  'Remove every journal record? Only historical activity is deleted — copy connections, authorization, credentials, and trading settings are not touched.'
              );
        if (!window.confirm(confirmMessage)) return;
        setIsBusy(true);
        setError('');
        try {
            await deleteCopyTradingJournal(
                selectedLoginid ? { copier_loginid: selectedLoginid } : {}
            );
            await Promise.all([loadSummary(), loadEntries(0, false)]);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The journal records could not be deleted.'));
        } finally {
            setIsBusy(false);
        }
    };

    const accountRows = credentials;
    const accountStatsById = new Map<string, { copied: number; failed: number; won: number; lost: number; profitByCurrency: Record<string, number> }>();
    (summary?.by_account || []).forEach(row => {
        if (!row.copier_loginid) return;
        const existing = accountStatsById.get(row.copier_loginid) || {
            copied: 0,
            failed: 0,
            won: 0,
            lost: 0,
            profitByCurrency: {} as Record<string, number>,
        };
        existing.copied += Number(row.copied) || 0;
        existing.failed += Number(row.failed) || 0;
        existing.won += Number(row.won) || 0;
        existing.lost += Number(row.lost) || 0;
        const currency = String(row.currency || '').toUpperCase();
        if (currency)
            existing.profitByCurrency[currency] =
                (existing.profitByCurrency[currency] || 0) + (Number(row.profit) || 0);
        accountStatsById.set(row.copier_loginid, existing);
    });

    // Overall strip: scope by demo/real (server aggregates everything; the
    // small aggregate rows are filtered here).
    const overallRows = (summary?.overall || []).filter(row => !accountType || row.account_type === accountType);
    const overallStats = aggregateStats(overallRows);
    const overallProfitTotal = Object.values(overallStats.profitByCurrency).reduce(
        (sum, value) => sum + value,
        0
    );
    const overallProfitLabel = formatProfitChips(overallStats.profitByCurrency);

    // Contract-type performance for the current scope.
    const typeRows = (summary?.by_contract_type || []).filter(
        row =>
            (!accountType || row.account_type === accountType) &&
            (!selectedLoginid || row.copier_loginid === selectedLoginid)
    );
    const typesByContract = new Map<string, { copied: number; failed: number; won: number; lost: number; profitByCurrency: Record<string, number> }>();
    typeRows.forEach(row => {
        const key = String(row.contract_type || '—');
        const existing = typesByContract.get(key) || {
            copied: 0,
            failed: 0,
            won: 0,
            lost: 0,
            profitByCurrency: {} as Record<string, number>,
        };
        existing.copied += Number(row.copied) || 0;
        existing.failed += Number(row.failed) || 0;
        existing.won += Number(row.won) || 0;
        existing.lost += Number(row.lost) || 0;
        const currency = String(row.currency || '').toUpperCase();
        if (currency)
            existing.profitByCurrency[currency] =
                (existing.profitByCurrency[currency] || 0) + (Number(row.profit) || 0);
        typesByContract.set(key, existing);
    });
    const contractTypeRows = [...typesByContract.entries()].sort((a, b) => b[1].copied - a[1].copied);

    const hasAnyData =
        overallStats.copied > 0 || overallStats.failed > 0 || entries.length > 0 || (summary?.by_account || []).length > 0;

    return (
        <section className='copy-trading__section'>
            <div className='copy-trading__journal-head'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    {selectedCredential ? (
                        <Localize
                            i18n_default_text='Activity journal — {{account}}'
                            values={{ account: selectedCredential.copier_loginid }}
                        />
                    ) : (
                        <Localize i18n_default_text='Activity journal' />
                    )}
                </Text>
                <div className='copy-trading__journal-actions'>
                    <div className='copy-trading__journal-filters'>
                        {(['all', 'demo', 'real'] as JournalFilter[]).map(option => (
                            <button
                                key={option}
                                className={classNames('copy-trading__journal-filter', {
                                    'copy-trading__journal-filter--active': filter === option,
                                })}
                                onClick={() => {
                                    setFilter(option);
                                    setSelectedLoginid('');
                                }}
                                disabled={isBusy}
                            >
                                {option === 'all' ? localize('All') : localize(option.toUpperCase())}
                            </button>
                        ))}
                    </div>
                    <Button
                        text={localize('Download CSV')}
                        onClick={exportCsv}
                        is_loading={isBusy}
                        is_disabled={isBusy || isLoading}
                        secondary
                    />
                    <Button
                        text={localize('Clear journal')}
                        onClick={clearJournal}
                        is_loading={isBusy}
                        is_disabled={isBusy || isLoading}
                        secondary
                    />
                </div>
            </div>

            <Text as='p' size='xs' className='copy-trading__muted'>
                {selectedCredential ? (
                    <Localize i18n_default_text="This copy account's independent replication history — demo and real activity are tracked separately. Clearing it never affects the copy connection." />
                ) : (
                    <Localize i18n_default_text='Replicated trades, wins, losses, and P/L per copy account and per contract type — demo and real activity tracked separately. Open an account to view its own journal.' />
                )}
            </Text>

            {schemaPending && !error && (
                <Text as='p' size='xs' className='copy-trading__muted'>
                    <Localize i18n_default_text='The activity journal is waiting for its database update (migration 027). Replication itself keeps running — run the migration in the Supabase SQL editor to enable this journal.' />
                </Text>
            )}

            {error && (
                <Text as='p' size='xs' className='copy-trading__error'>
                    {error}
                </Text>
            )}

            {selectedCredential && (
                <button
                    className='copy-trading__journal-back'
                    onClick={() => setSelectedLoginid('')}
                    disabled={isBusy}
                >
                    ← <Localize i18n_default_text='All copy accounts' />
                </button>
            )}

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
                    <Text as='strong' size='xs' className={overallProfitTotal >= 0 ? 'copy-trading__journal-profit--positive' : 'copy-trading__journal-profit--negative'}>
                        {overallProfitLabel || '—'}
                    </Text>
                </span>
                {syncedAt && (
                    <span className='copy-trading__journal-synced'>
                        <Text as='span' size='xs' className='copy-trading__muted'>
                            <Localize i18n_default_text='Updated {{time}}' values={{ time: entryTimeLabel(syncedAt) }} />
                        </Text>
                    </span>
                )}
            </div>

            {isLoading ? (
                <div className='copy-trading__empty'>
                    <Text as='p' size='xs' className='copy-trading__empty-text'>
                        <Localize i18n_default_text='Loading the activity journal…' />
                    </Text>
                </div>
            ) : !hasAnyData ? (
                <div className='copy-trading__empty'>
                    <Text as='p' size='xs' className='copy-trading__empty-text'>
                        <Localize i18n_default_text='No journal records yet. Every copied trade appears here with its outcome per copy account.' />
                    </Text>
                </div>
            ) : (
                <>
                    {!selectedLoginid && (
                        <div className='copy-trading__relationship-list'>
                            <Text as='p' size='xs' className='copy-trading__muted'>
                                <Localize i18n_default_text='Per copy account' />
                            </Text>
                            {accountRows.map((credential, index) => {
                                const stats = accountStatsById.get(credential.copier_loginid);
                                const profitChips = stats ? formatProfitChips(stats.profitByCurrency) : '';
                                return (
                                    <div className='copy-trading__relationship' key={credential.id}>
                                        <div>
                                            <Text as='strong' size='xs'>
                                                <Localize
                                                    i18n_default_text='Copy account #{{number}}'
                                                    values={{ number: index + 1 }}
                                                />
                                                {' · '}
                                                {credential.copier_loginid}
                                            </Text>
                                            <Text as='p' size='xs' className='copy-trading__muted'>
                                                {`${credential.copier_account_type.toUpperCase()} · ${credential.copier_currency}`}
                                            </Text>
                                            <span className='copy-trading__account-tag' title={credential.id}>
                                                {stableAccountTag(credential.id)}
                                            </span>
                                        </div>
                                        <div className='copy-trading__relationship-actions'>
                                            <Text as='span' size='xs'>
                                                {stats ? (
                                                    <Localize
                                                        i18n_default_text='{{copied}} copied · {{won}}W · {{lost}}L · {{rate}}'
                                                        values={{
                                                            copied: stats.copied,
                                                            won: stats.won,
                                                            lost: stats.lost,
                                                            rate: winRateLabel(stats.won, stats.lost),
                                                        }}
                                                    />
                                                ) : (
                                                    localize('No copied trades yet')
                                                )}
                                            </Text>
                                            {profitChips && <Text as='span' size='xs'>{profitChips}</Text>}
                                            <Button
                                                text={localize('View journal')}
                                                onClick={() => setSelectedLoginid(credential.copier_loginid)}
                                                is_disabled={isBusy}
                                                secondary
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {contractTypeRows.length > 0 && (
                        <div className='copy-trading__journal-types'>
                            <Text as='p' size='xs' className='copy-trading__muted'>
                                <Localize i18n_default_text='Performance by contract type' />
                            </Text>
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
                        </div>
                    )}

                    <div className='copy-trading__relationship-list'>
                        <Text as='p' size='xs' className='copy-trading__muted'>
                            <Localize i18n_default_text='Recent journal records' />
                        </Text>
                        {entries.length === 0 ? (
                            <div className='copy-trading__empty'>
                                <Text as='p' size='xs' className='copy-trading__empty-text'>
                                    <Localize i18n_default_text='No journal records for this view yet.' />
                                </Text>
                            </div>
                        ) : (
                            entries.map(entry => {
                                const profit =
                                    entry.status === 'copied' && entry.profit !== null
                                        ? `${Number(entry.profit) >= 0 ? '+' : '−'}${formatAmount(Math.abs(Number(entry.profit)))} ${entry.copier_currency}`
                                        : '';
                                return (
                                    <div className='copy-trading__relationship' key={entry.id}>
                                        <div>
                                            <Text as='strong' size='xs'>
                                                {`${entry.contract_type} · ${entry.symbol}`.replace(/^(\s*·\s*)+/, '')}
                                            </Text>
                                            <Text as='p' size='xs' className='copy-trading__muted'>
                                                {entryTimeLabel(entry.created_at)}
                                                {` · ${entry.copier_account_type.toUpperCase()} · ${entry.copier_loginid}`}
                                                {entry.stake ? ` · ${formatAmount(entry.stake)} ${entry.copier_currency}` : ''}
                                                {entry.contract_id ? ` · #${entry.contract_id}` : ''}
                                                {entry.status === 'failed' && entry.error_code
                                                    ? ` · ${entry.error_code}`
                                                    : ''}
                                            </Text>
                                        </div>
                                        <div className='copy-trading__relationship-actions'>
                                            {profit && <Text as='span' size='xs'>{profit}</Text>}
                                            <span
                                                className={classNames('copy-trading__status-badge', {
                                                    'copy-trading__status-badge--active': outcomeTone(entry) === 'success',
                                                    'copy-trading__status-badge--failed': outcomeTone(entry) === 'failed',
                                                    'copy-trading__status-badge--neutral': outcomeTone(entry) === 'neutral',
                                                })}
                                            >
                                                {outcomeLabel(entry)}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                        {hasMore && (
                            <div className='copy-trading__journal-more'>
                                <Button
                                    text={localize('Load more')}
                                    onClick={loadMore}
                                    is_loading={isBusy}
                                    is_disabled={isBusy}
                                    secondary
                                />
                            </div>
                        )}
                    </div>
                </>
            )}
        </section>
    );
};

export default CopyTradingJournal;
