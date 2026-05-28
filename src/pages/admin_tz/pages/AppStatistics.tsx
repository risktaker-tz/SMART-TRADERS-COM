import React, { useEffect, useState, useMemo } from 'react';
import Text from '@/components/shared_ui/text';
import Button from '@/components/shared_ui/button';
import Autocomplete from '@/components/shared_ui/autocomplete';
import { TItem } from '@/components/shared_ui/dropdown-list';
import RectangleSkeleton from '@/components/loader/rectangle-skeleton';
import { Localize } from '@deriv-com/translations';
import analysis_api from '@/external/bot-skeleton/services/api/analysis-api';
import { getAppId } from '@/components/shared/utils/config/config';
import { V2GetActiveToken, V2GetActiveClientId } from '@/external/bot-skeleton/services/api/appId';
import { DEFAULT_APP_SETTINGS, getAppSetting } from '@/utils/supabase/appSettings';

// App Details Component
const AppDetailsCard: React.FC<{ title: string; value: string | number; loading?: boolean }> = ({ 
    title, 
    value, 
    loading = false 
}) => (
    <div
        style={{
            border: '1px solid var(--border-normal)',
            borderRadius: '8px',
            padding: '1.2rem 1.6rem',
            background: 'var(--general-main-1)',
            minWidth: '20rem',
            flex: '1',
            maxWidth: '300px',
        }}
    >
        <Text as='div' size='xs' style={{ 
            marginBottom: '0.8rem',
            color: 'var(--text-less-prominent)'
        }}>
            {title}
        </Text>
        <Text 
            as='div' 
            size='s' 
            weight='bold'
            style={{ 
                wordBreak: 'break-word',
                overflowWrap: 'break-word',
                lineHeight: '1.4',
                color: 'var(--text-prominent)'
            }}
        >
            {loading ? 'Loading...' : value || 'N/A'}
        </Text>
    </div>
);

// Markup Statistics Component  
const MarkupStatsCard: React.FC<{ 
    title: string; 
    amount: number; 
    currency?: string;
    transactions?: number;
    loading?: boolean 
}> = ({ title, amount, currency = 'USD', transactions, loading = false }) => (
    <div
        style={{
            border: '1px solid var(--border-normal)',
            borderRadius: '12px',
            padding: '2rem 2.4rem',
            background: 'var(--general-main-1)',
            minWidth: '28rem',
            textAlign: 'center',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.1)',
            position: 'relative',
        }}
    >
        {loading ? (
            <>
                <Text as='div' size='s' style={{ 
                    marginBottom: '1.2rem',
                    color: 'var(--text-less-prominent)'
                }}>
                    {title}
                </Text>
                <div style={{ marginBottom: '0.8rem', display: 'flex', justifyContent: 'center' }}>
                    <RectangleSkeleton width='120px' height='32px' />
                </div>
                <Text as='div' size='xs' style={{ 
                    marginBottom: '0.4rem',
                    color: 'var(--text-less-prominent)'
                }}>
                    {currency}
                </Text>
                {transactions !== undefined && (
                    <div style={{ marginTop: '0.8rem', display: 'flex', justifyContent: 'center' }}>
                        <RectangleSkeleton width='150px' height='16px' />
                    </div>
                )}
            </>
        ) : (
            <>
                <Text as='div' size='s' style={{ 
                    marginBottom: '1.2rem',
                    color: 'var(--text-less-prominent)'
                }}>
                    {title}
                </Text>
                <Text 
                    as='div' 
                    size='xxl' 
                    weight='bold' 
                    style={{ 
                        marginBottom: '0.8rem', 
                        fontSize: '2.4rem',
                        color: 'var(--status-success)'
                    }}
                >
                    ${amount.toFixed(2)}
                </Text>
                <Text as='div' size='xs' style={{ 
                    marginBottom: '0.4rem',
                    color: 'var(--text-less-prominent)'
                }}>
                    {currency}
                </Text>
                {transactions !== undefined && (
                    <Text as='div' size='s' style={{ 
                        marginTop: '0.8rem',
                        color: 'var(--text-general)'
                    }}>
                        {transactions.toLocaleString()} transactions
                    </Text>
                )}
            </>
        )}
    </div>
);

interface AppDetails {
    app_id: string | number;
    legacy_app_id?: string | number;
    app_markup_percentage: number | string;
    name: string;
    redirect_uri: string;
    source?: 'configured' | 'deriv';
}

interface MarkupStats {
    total_app_markup_usd: number;
    total_transactions_count: number;
}

const AppStatistics: React.FC = () => {
    const [configuredDetails, setConfiguredDetails] = useState<AppDetails>({
        app_id: getAppId() || DEFAULT_APP_SETTINGS.app_id,
        legacy_app_id: window.localStorage.getItem('config.legacy_app_id') || DEFAULT_APP_SETTINGS.legacy_app_id,
        app_markup_percentage: DEFAULT_APP_SETTINGS.app_markup_percentage,
        name: DEFAULT_APP_SETTINGS.app_name,
        redirect_uri: window.localStorage.getItem('config.redirect_url') || DEFAULT_APP_SETTINGS.redirect_url,
        source: 'configured',
    });
    const [appDetails, setAppDetails] = useState<AppDetails | null>(null);
    const [markupStats, setMarkupStats] = useState<MarkupStats | null>(null);
    const [appDetailsLoading, setAppDetailsLoading] = useState(false);
    const [markupStatsLoading, setMarkupStatsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    
    // Get current month index (0-11) for initial state
    const currentMonthIndex = useMemo(() => new Date().getMonth(), []);
    const [selectedMonth, setSelectedMonth] = useState<number>(currentMonthIndex);

    // Generate month options dynamically
    const monthOptions = useMemo(() => {
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        const months: TItem[] = [];
        
        for (let i = 0; i <= currentMonth; i++) {
            const date = new Date(currentYear, i, 1);
            const monthName = i === currentMonth ? 'This month' : date.toLocaleString('default', { month: 'long' });
            months.push({ 
                text: monthName, 
                value: String(i)
            });
        }
        
        return months;
    }, []);

    // Get selected month display text
    const selectedMonthText = useMemo(() => {
        const option = monthOptions.find(opt => opt.value === String(selectedMonth));
        return option?.text || 'This month';
    }, [selectedMonth, monthOptions]);

    // Calculate date range based on selected month
    const getDateRange = (monthIndex: number) => {
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        
        // Start of selected month
        const fromDate = new Date(currentYear, monthIndex, 1);
        
        // End of selected month (or current date if "This month")
        let toDate: Date;
        if (monthIndex === currentMonth) {
            // For current month, use today's date
            toDate = now;
        } else {
            // For past months, use last day of that month
            toDate = new Date(currentYear, monthIndex + 1, 0); // Last day of the month
        }
        
        // Format dates as required by API (YYYY-MM-DD HH:MM:SS)
        const formatDate = (date: Date, isEndOfDay: boolean = false) => {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            const time = isEndOfDay ? '23:59:59' : '00:00:00';
            return `${year}-${month}-${day} ${time}`;
        };

        return {
            date_from: formatDate(fromDate),
            // Always use end of day for toDate to include full day's data
            date_to: formatDate(toDate, true),
            // Also return formatted dates for display (DD/MM/YYYY)
            display_from: formatDateForDisplay(fromDate),
            display_to: formatDateForDisplay(toDate)
        };
    };

    const loadConfiguredDetails = async () => {
        const [dbAppId, dbLegacyAppId, dbAppName, dbMarkupPercentage, dbRedirectUrl] = await Promise.all([
            getAppSetting('app_id'),
            getAppSetting('legacy_app_id'),
            getAppSetting('app_name'),
            getAppSetting('app_markup_percentage'),
            getAppSetting('redirect_url'),
        ]);

        const nextDetails: AppDetails = {
            app_id: dbAppId || getAppId() || DEFAULT_APP_SETTINGS.app_id,
            legacy_app_id:
                dbLegacyAppId ||
                window.localStorage.getItem('config.legacy_app_id') ||
                DEFAULT_APP_SETTINGS.legacy_app_id,
            name: dbAppName || DEFAULT_APP_SETTINGS.app_name,
            app_markup_percentage: dbMarkupPercentage || DEFAULT_APP_SETTINGS.app_markup_percentage,
            redirect_uri:
                dbRedirectUrl ||
                window.localStorage.getItem('config.redirect_url') ||
                DEFAULT_APP_SETTINGS.redirect_url,
            source: 'configured',
        };

        setConfiguredDetails(nextDetails);
        return nextDetails;
    };

    const getDisplayDetails = () => ({
        app_id: appDetails?.app_id || configuredDetails.app_id,
        legacy_app_id: appDetails?.legacy_app_id || configuredDetails.legacy_app_id || DEFAULT_APP_SETTINGS.legacy_app_id,
        name: appDetails?.name || configuredDetails.name,
        app_markup_percentage:
            appDetails?.app_markup_percentage ?? configuredDetails.app_markup_percentage ?? DEFAULT_APP_SETTINGS.app_markup_percentage,
        redirect_uri: appDetails?.redirect_uri || configuredDetails.redirect_uri,
        source: appDetails?.source || configuredDetails.source,
    });

    // Format date for display (DD/MM/YYYY)
    const formatDateForDisplay = (date: Date): string => {
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        return `${day}/${month}/${year}`;
    };

    const fetchAppDetails = async () => {
        setAppDetailsLoading(true);
        try {
            await analysis_api.init();
            if (!analysis_api.api) {
                throw new Error('Failed to initialize API connection');
            }

            const configured = await loadConfiguredDetails();

            // Check if user is logged in with Deriv
            const token = V2GetActiveToken();
            const loginId = V2GetActiveClientId();
            
            if (!token || !loginId) {
                setAppDetails(configured);
                throw new Error('Live Deriv developer details require a Deriv login. Configured app details are shown below.');
            }

            // Authorize the API connection
            const authResult = await analysis_api.api.authorize(token);
            if (authResult?.error) {
                throw new Error(`Authentication failed: ${authResult.error.message || 'Please log in to Deriv'}`);
            }

            const app_id = String(configured.app_id || getAppId() || '');
            if (!app_id) {
                throw new Error('App ID not found in environment variables');
            }

            const response = await analysis_api.api.send({
                app_get: app_id
            });

            if (response?.error) {
                throw new Error(response.error.message || 'Failed to fetch app details');
            }

            if (response?.app_get) {
                const { app_id: id, app_markup_percentage, name, redirect_uri } = response.app_get;
                setAppDetails({
                    app_id: id || configured.app_id,
                    legacy_app_id: configured.legacy_app_id,
                    app_markup_percentage: app_markup_percentage ?? configured.app_markup_percentage,
                    name: name || configured.name,
                    redirect_uri: redirect_uri || configured.redirect_uri,
                    source: 'deriv',
                });
            }
        } catch (err) {
            console.error('Error fetching app details:', err);
            throw err;
        } finally {
            setAppDetailsLoading(false);
        }
    };

    const fetchMarkupStats = async (monthIndex: number) => {
        setMarkupStatsLoading(true);
        setError(null);
        try {
            await analysis_api.init();
            if (!analysis_api.api) {
                throw new Error('Failed to initialize API connection');
            }

            // Check if user is logged in with Deriv
            const token = V2GetActiveToken();
            const loginId = V2GetActiveClientId();
            
            if (!token || !loginId) {
                throw new Error('Please log in to your Deriv account first to view markup statistics');
            }

            // Authorize the API connection (reuse existing authorization if available)
            const authResult = await analysis_api.api.authorize(token);
            if (authResult?.error) {
                throw new Error(`Authentication failed: ${authResult.error.message || 'Please log in to Deriv'}`);
            }

            const { date_from, date_to } = getDateRange(monthIndex);

            const response = await analysis_api.api.send({
                app_markup_statistics: 1,
                date_from,
                date_to
            });

            if (response?.error) {
                throw new Error(response.error.message || 'Failed to fetch markup statistics');
            }

            if (response?.app_markup_statistics) {
                const { total_app_markup_usd, total_transactions_count } = response.app_markup_statistics;
                setMarkupStats({
                    total_app_markup_usd: total_app_markup_usd || 0,
                    total_transactions_count: total_transactions_count || 0
                });
            }
        } catch (err: any) {
            console.error('Error fetching markup stats:', err);
            setError(err.message || 'Failed to fetch markup statistics');
        } finally {
            setMarkupStatsLoading(false);
        }
    };

    const loadData = async () => {
        setError(null);
        const configured = await loadConfiguredDetails();
        
        // Check if user is logged in before making API calls
        const token = V2GetActiveToken();
        const loginId = V2GetActiveClientId();
        
        if (!token || !loginId) {
            setAppDetails(configured);
            setMarkupStats({ total_app_markup_usd: 0, total_transactions_count: 0 });
            setError('Configured details are shown. Log in to the Deriv developer account that owns the App ID to load live markup earnings.');
            return;
        }
        
        try {
            // Fetch app details only if not already loaded
            if (!appDetails) {
                await fetchAppDetails();
            }
            // Fetch markup stats for current month
            await fetchMarkupStats(selectedMonth);
        } catch (err: any) {
            setMarkupStats({ total_app_markup_usd: 0, total_transactions_count: 0 });
            setError(`Configured details are shown. Live Deriv statistics unavailable: ${err.message || 'Failed to load app statistics'}`);
        }
    };

    // Handle month selection change
    const handleMonthChange = (item: TItem) => {
        if (!item || typeof item === 'string') return;
        const monthValue = item.value;
        if (monthValue !== undefined) {
            const monthIndex = parseInt(String(monthValue), 10);
            if (!isNaN(monthIndex) && monthIndex >= 0 && monthIndex <= 11) {
                setSelectedMonth(monthIndex);
            }
        }
    };

    // Initial load: fetch app details and markup stats
    useEffect(() => {
        loadData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // When month changes, fetch new markup stats (but not app details)
    useEffect(() => {
        const token = V2GetActiveToken();
        const loginId = V2GetActiveClientId();
        
        if (token && loginId && appDetails) {
            // Only fetch markup stats, app details are already loaded
            fetchMarkupStats(selectedMonth);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedMonth]);

    const token = V2GetActiveToken();
    const loginId = V2GetActiveClientId();
    const isDerivLoggedIn = !!(token && loginId);
    const isLoading = appDetailsLoading || markupStatsLoading;
    const displayDetails = getDisplayDetails();

    return (
        <div style={{ padding: '0' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2.4rem' }}>
                <Text as='h3' size='l' weight='bold' style={{
                    color: 'var(--text-prominent)'
                }}>
                    <Localize i18n_default_text='App Statistics' />
                </Text>
                <Button 
                    onClick={loadData} 
                    text='Refresh' 
                    secondary 
                    small 
                    has_effect
                    disabled={isLoading || !isDerivLoggedIn}
                    style={{ marginTop: '2px' }}
                />
            </div>

            {/* Authentication Warning */}
            {!isDerivLoggedIn && (
                <div style={{ 
                    padding: '1.6rem', 
                    marginBottom: '2rem', 
                    background: 'var(--general-main-2)', 
                    borderRadius: '8px',
                    border: '1px solid var(--border-normal)'
                }}>
                    <Text size='s' weight='bold' style={{ 
                        marginBottom: '0.8rem',
                        color: 'var(--text-prominent)'
                    }}>
                        <Localize i18n_default_text='Deriv Account Required' />
                    </Text>
                    <Text size='xs' style={{
                        color: 'var(--text-less-prominent)'
                    }}>
                        <Localize i18n_default_text='To view app statistics and markup earnings, please log in to your Deriv account first. These statistics require access to your developer account data.' />
                    </Text>
                </div>
            )}

            {error && (
                <div style={{ 
                    padding: '1.2rem', 
                    marginBottom: '2rem', 
                    background: 'var(--general-main-2)', 
                    borderRadius: '8px',
                    border: '1px solid var(--status-danger)'
                }}>
                    <Text size='s' style={{
                        color: 'var(--status-danger)'
                    }}>
                        {error}
                    </Text>
                </div>
            )}

            {/* App Details Section */}
            <div style={{ marginBottom: '3.2rem' }}>
                <Text as='h4' size='m' weight='bold' style={{ 
                    marginBottom: '1.6rem',
                    color: 'var(--text-prominent)'
                }}>
                    <Localize i18n_default_text='Application Details' />
                </Text>
                <div style={{ display: 'flex', gap: '1.6rem', flexWrap: 'wrap' }}>
                    <AppDetailsCard 
                        title="New OAuth App ID" 
                        value={displayDetails.app_id || DEFAULT_APP_SETTINGS.app_id} 
                        loading={appDetailsLoading}
                    />
                    <AppDetailsCard
                        title="Legacy App ID"
                        value={displayDetails.legacy_app_id || DEFAULT_APP_SETTINGS.legacy_app_id}
                        loading={appDetailsLoading}
                    />
                    <AppDetailsCard 
                        title="App Name" 
                        value={displayDetails.name || DEFAULT_APP_SETTINGS.app_name}
                        loading={appDetailsLoading}
                    />
                    <AppDetailsCard 
                        title="Markup Percentage" 
                        value={`${displayDetails.app_markup_percentage ?? DEFAULT_APP_SETTINGS.app_markup_percentage}%`}
                        loading={appDetailsLoading}
                    />
                    <AppDetailsCard 
                        title="OAuth Callback URL" 
                        value={displayDetails.redirect_uri || DEFAULT_APP_SETTINGS.redirect_url}
                        loading={appDetailsLoading}
                    />
                    <AppDetailsCard
                        title="Details Source"
                        value={displayDetails.source === 'deriv' ? 'Deriv live API' : 'Configured admin settings'}
                        loading={appDetailsLoading}
                    />
                </div>
                <Text as='p' size='xs' style={{ marginTop: '1rem', color: 'var(--text-less-prominent)' }}>
                    New users authenticate through the OAuth App ID and callback URL. Legacy users keep the fallback App ID available during migration.
                </Text>
            </div>

            {/* Markup Statistics Section */}
            <div>
                <div style={{ marginBottom: '2rem' }}>
                    <Text as='h4' size='m' weight='bold' style={{ 
                        marginBottom: '1rem',
                        color: 'var(--text-prominent)'
                    }}>
                        <Localize i18n_default_text='Markup Earnings' />
                    </Text>
                    
                    {/* Month Selector Dropdown */}
                    <div style={{ marginBottom: '1rem', maxWidth: '24rem' }}>
                        <Text as='div' size='xxs' weight='bold' style={{ 
                            marginBottom: '0.4rem',
                            color: 'var(--text-less-prominent)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.08rem'
                        }}>
                            <Localize i18n_default_text='Select Month' />
                        </Text>
                        <div style={{ width: '100%' }}>
                            <Autocomplete
                                autoComplete='off'
                                className='app-statistics__month-selector'
                                inputMode='none'
                                readOnly
                                value={selectedMonthText}
                                list_items={monthOptions}
                                onItemSelection={handleMonthChange}
                                data_testid='dt_app_statistics_month_selector'
                                historyValue=''
                                input_id='month-selector-input'
                                dropdown_offset='0px'
                                list_height='200px'
                                list_portal_id=''
                                not_found_text='No months available'
                                onHideDropdownList={() => {}}
                                should_filter_by_char={false}
                                is_alignment_top={false}
                            />
                            <style>{`
                                .app-statistics__month-selector {
                                    width: 100%;
                                }
                                .app-statistics__month-selector .dc-autocomplete__input-field {
                                    width: 100%;
                                }
                            `}</style>
                        </div>
                    </div>
                    
                    {/* Period Display */}
                    {(() => {
                        const dateRange = getDateRange(selectedMonth);
                        return (
                            <Text size='s' style={{ 
                                color: 'var(--text-general)',
                                display: 'block',
                                marginBottom: '0.4rem'
                            }}>
                                Period: {dateRange.display_from} - {dateRange.display_to}
                            </Text>
                        );
                    })()}
                    <Text size='xs' style={{ 
                        color: 'var(--text-less-prominent)',
                        display: 'block'
                    }}>
                        <Localize i18n_default_text='Note: Deriv pays markup commissions around the 15th of each month' />
                    </Text>
                </div>
                
                <div style={{ display: 'flex', gap: '2rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <MarkupStatsCard 
                        title="Total Markup Earnings" 
                        amount={markupStats?.total_app_markup_usd || 0}
                        transactions={markupStats?.total_transactions_count || 0}
                        loading={markupStatsLoading}
                    />
                </div>
            </div>
        </div>
    );
};

export default AppStatistics;
