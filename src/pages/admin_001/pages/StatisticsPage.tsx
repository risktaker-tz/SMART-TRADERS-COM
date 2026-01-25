import React, { useEffect, useState } from 'react';
import AdminLogin from '@/pages/admin/components/admin-login';
import Text from '@/components/shared_ui/text';
import Button from '@/components/shared_ui/button';
import Tabs from '@/components/shared_ui/tabs/tabs';
import { Localize } from '@deriv-com/translations';
import { getStatistics, refreshStatistics, TStatistics } from '@/utils/supabase/statistics';
import AppStatistics from './AppStatistics';
import UserStatistics from './UserStatistics';

const StatisticsPage: React.FC = () => {
	const isLoggedIn = sessionStorage.getItem('admin_logged_in') === 'true';
	const [activeTab, setActiveTab] = useState(0);

	if (!isLoggedIn) return <AdminLogin onLoginSuccess={() => window.location.reload()} />;

	return (
		<div className='admin'>
			<Tabs active_index={activeTab} onTabItemClick={setActiveTab} top>
				<div label='User Statistics'>
					<UserStatistics />
				</div>
				<div label='App Statistics'>
					<AppStatistics />
				</div>
			</Tabs>
		</div>
	);
};

export default StatisticsPage;
