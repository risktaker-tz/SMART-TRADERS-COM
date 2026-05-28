import React, { useEffect, useState } from 'react';
import Text from '@/components/shared_ui/text';
import Button from '@/components/shared_ui/button';
import Tabs from '@/components/shared_ui/tabs/tabs';
import { Localize } from '@deriv-com/translations';
import { getStatistics, refreshStatistics, TStatistics } from '@/utils/supabase/statistics';
import AppStatistics from './AppStatistics';
import UserStatistics from './UserStatistics';

const StatisticsPage: React.FC = () => {
	const [activeTab, setActiveTab] = useState(0);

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
