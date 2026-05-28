import React, { useState, useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { useDevice } from '@deriv-com/ui';
import { localize } from '@deriv-com/translations';
import Tabs from '@/components/shared_ui/tabs/tabs';
import AdminLogin from './components/admin-login';
import BotForm from './components/bot-form';
import BotManagement from './components/bot-management';
import { clearAdminSession, validateAdminSession } from '@/utils/supabase/adminSession';
import './admin.scss';

const Admin = observer(() => {
    const { isDesktop } = useDevice();
    const [isLoggedIn, setIsLoggedIn] = useState(false);
    const [activeTab, setActiveTab] = useState(0);

    useEffect(() => {
        validateAdminSession().then(setIsLoggedIn);
    }, []);

    const handleLoginSuccess = () => {
        setIsLoggedIn(true);
    };

    const handleLogout = () => {
        clearAdminSession();
        setIsLoggedIn(false);
        setActiveTab(0);
    };

    if (!isLoggedIn) {
        return <AdminLogin onLoginSuccess={handleLoginSuccess} />;
    }

    const handleFormSuccess = () => {
        setActiveTab(1); // Switch to Manage Bots tab
    };

    const handleManagementRefresh = () => {
        // Refresh handled internally by BotManagement component
    };

    const tabs = [
        {
            label: localize('Add Bot'),
            content: <BotForm onSuccess={handleFormSuccess} />,
        },
        {
            label: localize('Manage Bots'),
            content: <BotManagement onRefresh={handleManagementRefresh} />,
        },
    ];

    return (
        <div className='admin'>
            <div className='admin__header'>
                <div className='admin__header-content'>
                    <h1 className='admin__title'>{localize('Admin Panel')}</h1>
                    <button onClick={handleLogout} className='admin__logout-button'>
                        {localize('Logout')}
                    </button>
                </div>
            </div>
            <div className='admin__content'>
                <Tabs active_index={activeTab} onTabItemClick={setActiveTab} top>
                    {tabs.map((tab, index) => (
                        <div key={index} label={tab.label}>
                            {tab.content}
                        </div>
                    ))}
                </Tabs>
            </div>
        </div>
    );
});

export default Admin;
