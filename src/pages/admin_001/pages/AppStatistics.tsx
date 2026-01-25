import React, { useEffect, useState } from 'react';
import Text from '@/components/shared_ui/text';
import Button from '@/components/shared_ui/button';
import { Localize } from '@deriv-com/translations';
import analysis_api from '@/external/bot-skeleton/services/api/analysis-api';
import { getAppId } from '@/components/shared/utils/config/config';
import { V2GetActiveToken, V2GetActiveClientId } from '@/external/bot-skeleton/services/api/appId';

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
        }}
    >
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
            {loading ? 'Loading...' : `$${amount.toFixed(2)}`}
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
                {loading ? '...' : `${transactions.toLocaleString()} transactions`}
            </Text>
        )}
    </div>
);

interface AppDetails {
    app_id: number;
    app_markup_percentage: number;
    name: string;
    redirect_uri: string;
}

interface MarkupStats {
    total_app_markup_usd: number;
    total_transactions_count: number;
}

const AppStatistics: React.FC = () => {
    const [appDetails, setAppDetails] = useState<AppDetails | null>(null);
    const [markupStats, setMarkupStats] = useState<MarkupStats | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Calculate date range: 15th of last month to current date
    const getDateRange = () => {
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        
        // Get 15th of last month
        const lastMonth = currentMonth === 0 ? 11 : currentMonth - 1;
        const lastMonthYear = currentMonth === 0 ? currentYear - 1 : currentYear;
        const fromDate = new Date(lastMonthYear, lastMonth, 15);
        
        // Format dates as required by API (YYYY-MM-DD HH:MM:SS)
        const formatDate = (date: Date) => {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            return `${year}-${month}-${day} 00:00:00`;
        };

        return {
            date_from: formatDate(fromDate),
            date_to: formatDate(now)
        };
    };

    const fetchAppDetails = async () => {
        try {
            await analysis_api.init();
            if (!analysis_api.api) {
                throw new Error('Failed to initialize API connection');
            }

            // Check if user is logged in with Deriv
            const token = V2GetActiveToken();
            const loginId = V2GetActiveClientId();
            
            if (!token || !loginId) {
                throw new Error('Please log in to your Deriv account first to view app statistics');
            }

            // Authorize the API connection
            const authResult = await analysis_api.api.authorize(token);
            if (authResult?.error) {
                throw new Error(`Authentication failed: ${authResult.error.message || 'Please log in to Deriv'}`);
            }

            const app_id = parseInt(getAppId() || '0');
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
                    app_id: id,
                    app_markup_percentage,
                    name,
                    redirect_uri
                });
            }
        } catch (err) {
            console.error('Error fetching app details:', err);
            throw err;
        }
    };

    const fetchMarkupStats = async () => {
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

            const { date_from, date_to } = getDateRange();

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
        } catch (err) {
            console.error('Error fetching markup stats:', err);
            throw err;
        }
    };

    const loadData = async () => {
        setLoading(true);
        setError(null);
        
        // Check if user is logged in before making API calls
        const token = V2GetActiveToken();
        const loginId = V2GetActiveClientId();
        
        if (!token || !loginId) {
            setError('Please log in to your Deriv account to view app statistics');
            setLoading(false);
            return;
        }
        
        try {
            await Promise.all([
                fetchAppDetails(),
                fetchMarkupStats()
            ]);
        } catch (err: any) {
            setError(err.message || 'Failed to load app statistics');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    const { date_from, date_to } = getDateRange();

    const token = V2GetActiveToken();
    const loginId = V2GetActiveClientId();
    const isDerivLoggedIn = !!(token && loginId);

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
                    disabled={loading || !isDerivLoggedIn}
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
                        title="App ID" 
                        value={appDetails?.app_id || getAppId() || 'N/A'} 
                        loading={loading}
                    />
                    <AppDetailsCard 
                        title="App Name" 
                        value={appDetails?.name || 'N/A'} 
                        loading={loading}
                    />
                    <AppDetailsCard 
                        title="Markup Percentage" 
                        value={appDetails?.app_markup_percentage ? `${appDetails.app_markup_percentage}%` : 'N/A'} 
                        loading={loading}
                    />
                    <AppDetailsCard 
                        title="Redirect URI" 
                        value={appDetails?.redirect_uri || 'N/A'} 
                        loading={loading}
                    />
                </div>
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
                    <Text size='s' style={{ 
                        color: 'var(--text-general)',
                        display: 'block',
                        marginBottom: '0.4rem'
                    }}>
                        Period: {new Date(date_from).toLocaleDateString()} - {new Date(date_to).toLocaleDateString()}
                    </Text>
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
                        loading={loading}
                    />
                </div>
            </div>
        </div>
    );
};

export default AppStatistics;