import React, { useState } from 'react';
import AdminLogin from '@/pages/admin/components/admin-login';
import BotForm from '@/pages/admin/components/bot-form';
import BotManagement from '@/pages/admin/components/bot-management';
import Tabs from '@/components/shared_ui/tabs/tabs';

const BotsManagementPage: React.FC = () => {
	const isLoggedIn = sessionStorage.getItem('admin_logged_in') === 'true';
	const [activeTab, setActiveTab] = useState(0);

	if (!isLoggedIn) return <AdminLogin onLoginSuccess={() => window.location.reload()} />;

	return (
		<div className='admin'>
			<Tabs active_index={activeTab} onTabItemClick={setActiveTab} top>
				<div label='Add Bot'>
					<BotForm onSuccess={() => setActiveTab(1)} />
				</div>
				<div label='Manage Bots'>
					<BotManagement />
				</div>
			</Tabs>
		</div>
	);
};

export default BotsManagementPage;
