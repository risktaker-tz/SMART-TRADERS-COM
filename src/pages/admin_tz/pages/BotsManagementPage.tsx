import React, { useState } from 'react';
import Tabs from '@/components/shared_ui/tabs/tabs';
import BotCategoryManagement from '@/pages/admin/components/bot-category-management';
import BotForm from '@/pages/admin/components/bot-form';
import BotManagement from '@/pages/admin/components/bot-management';

const BotsManagementPage: React.FC = () => {
	const [activeTab, setActiveTab] = useState(0);

	return (
		<div className='admin'>
			<Tabs active_index={activeTab} onTabItemClick={setActiveTab} top>
				<div label='Add Bot'>
					<BotForm onSuccess={() => setActiveTab(1)} />
				</div>
				<div label='Manage Bots'>
					<BotManagement />
				</div>
				<div label='Categories'>
					<BotCategoryManagement />
				</div>
			</Tabs>
		</div>
	);
};

export default BotsManagementPage;
