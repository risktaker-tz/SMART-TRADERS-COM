import React, { useMemo, useState, useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Tabs from '@/components/shared_ui/tabs/tabs';
import Button from '@/components/shared_ui/button';
import { Localize, useTranslations } from '@deriv-com/translations';
import { LabelPairedBriefcaseCaptionRegularIcon, LabelPairedChartMixedCaptionRegularIcon, LabelPairedGearCaptionRegularIcon } from '@deriv/quill-icons';
import { ADMIN_TABS, ADMIN_TAB_IDS, ADMIN_TAB_NAMES } from '@/constants/admin-contents';
import AdminLogin from '@/pages/admin/components/admin-login';
import BotsManagementPage from './pages/BotsManagementPage';
import StatisticsPage from './pages/StatisticsPage';
import SettingsPage from './pages/SettingsPage';
import '../admin/admin.scss';
import './admin-layout.scss';

const AdminLayout: React.FC = () => {
	const navigate = useNavigate();
	const location = useLocation();
	const { localize } = useTranslations();
    const [is_open, setIsOpen] = useState(false);
    const [activeTab, setActiveTab] = useState(0);
    const isLoggedIn = sessionStorage.getItem('admin_logged_in') === 'true';

	const onLogout = () => {
		sessionStorage.removeItem('admin_logged_in');
		sessionStorage.removeItem('admin_username');
		navigate('/admin_001');
		navigate('/admin_001#bots_management');
	};

	// Handle tab changes with hash-based navigation
	const handleTabChange = (tab_index: number) => {
		setActiveTab(tab_index);
		const tab_name = ADMIN_TAB_NAMES[tab_index];
		navigateToTab(tab_name, tab_index);
	};

	// Navigate to specific admin tab with hash-based routing
	const navigateToTab = (tab_name: string, tab_index: number) => {
		navigate(`/admin_001#${tab_name}`, { replace: true });
	};

	// Update active tab based on current hash
	useEffect(() => {
		const current_hash = location.hash.replace('#', '');
		if (current_hash === 'bots_management') {
			setActiveTab(ADMIN_TABS.BOTS_MANAGEMENT);
		} else if (current_hash === 'statics') {
			setActiveTab(ADMIN_TABS.STATICS);
		} else if (current_hash === 'settings') {
			setActiveTab(ADMIN_TABS.SETTINGS);
		} else {
			// Default to bots management if no hash
			setActiveTab(ADMIN_TABS.BOTS_MANAGEMENT);
			navigate('/admin_001#bots_management', { replace: true });
		}
	}, [location.hash, navigate]);

    if (!isLoggedIn) {
        return <AdminLogin onLoginSuccess={() => window.location.reload()} />;
    }

	return (
		<div className='admin admin-layout'>
            {/* Fixed Header */}
            <div className='admin-layout__header'>
                <div className='admin-layout__header-left'>
                    <h1 className='admin__title'>{localize('Admin Panel')}</h1>
                </div>
                <div className='admin-layout__header-right'>
                    <Button onClick={onLogout} text={localize('Logout')} secondary small />
                </div>
            </div>

            {/* Fixed Navigation Tabs */}
            <div className='admin-layout__navigation'>
                <div className='admin-layout__tabs'>
                    <div 
                        className={`admin-layout__tab ${activeTab === ADMIN_TABS.BOTS_MANAGEMENT ? 'admin-layout__tab--active' : ''}`}
                        onClick={() => handleTabChange(ADMIN_TABS.BOTS_MANAGEMENT)}
                    >
                        <LabelPairedBriefcaseCaptionRegularIcon
                            height='20px'
                            width='20px'
                            fill='var(--text-general)'
                        />
                        <span>{localize('Bots Management')}</span>
                    </div>
                    <div 
                        className={`admin-layout__tab ${activeTab === ADMIN_TABS.STATICS ? 'admin-layout__tab--active' : ''}`}
                        onClick={() => handleTabChange(ADMIN_TABS.STATICS)}
                    >
                        <LabelPairedChartMixedCaptionRegularIcon
                            height='20px'
                            width='20px'
                            fill='var(--text-general)'
                        />
                        <span>{localize('Statistics')}</span>
                    </div>
                    <div 
                        className={`admin-layout__tab ${activeTab === ADMIN_TABS.SETTINGS ? 'admin-layout__tab--active' : ''}`}
                        onClick={() => handleTabChange(ADMIN_TABS.SETTINGS)}
                    >
                        <LabelPairedGearCaptionRegularIcon
                            height='20px'
                            width='20px'
                            fill='var(--text-general)'
                        />
                        <span>{localize('Settings')}</span>
                    </div>
                </div>
            </div>

            {/* Scrollable Content Area */}
            <div className='admin-layout__content'>
                {activeTab === ADMIN_TABS.BOTS_MANAGEMENT && <BotsManagementPage />}
                {activeTab === ADMIN_TABS.STATICS && <StatisticsPage />}
                {activeTab === ADMIN_TABS.SETTINGS && <SettingsPage />}
            </div>
		</div>
	);
};

export default AdminLayout;
