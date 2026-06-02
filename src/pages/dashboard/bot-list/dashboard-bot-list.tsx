import React from 'react';
import { observer } from 'mobx-react-lite';
import Text from '@/components/shared_ui/text';
import { DBOT_TABS } from '@/constants/bot-contents';
import { getSavedWorkspaces } from '@/external/bot-skeleton';
import main_xml from '@/external/bot-skeleton/scratch/xml/main.xml';
import { useStore } from '@/hooks/useStore';
import { Localize, localize } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import DeleteDialog from './delete-dialog';
import RecentWorkspace from './recent-workspace';
import './index.scss';

type THeader = {
    label: string;
    className: string;
};

const HEADERS: THeader[] = [
    {
        label: localize('Bot name'),
        className: 'bot-list__header__label',
    },
    {
        label: localize('Last modified'),
        className: 'bot-list__header__time-stamp',
    },
    {
        label: localize('Status'),
        className: 'bot-list__header__load-type',
    },
];

const getBlockTypeSignature = (xml: string) => {
    try {
        const xmlDoc = new DOMParser().parseFromString(xml, 'text/xml');
        return Array.from(xmlDoc.getElementsByTagName('block'))
            .map(block => block.getAttribute('type') || '')
            .sort()
            .join('|');
    } catch {
        return '';
    }
};

const defaultWorkspaceSignature = getBlockTypeSignature(main_xml);

export const getDashboardManageableStrategies = (strategies: { [key: string]: string }[] = []) =>
    strategies.filter(strategy => {
        const name = (strategy?.name || '').trim();
        const xml = (strategy?.xml || '').trim();
        const saveType = (strategy?.save_type || '').trim().toLowerCase();

        if (!xml) return false;
        if (!name) return false;
        if (!saveType || saveType === 'null' || saveType === 'undefined') return false;

        const isDefaultShell = getBlockTypeSignature(xml) === defaultWorkspaceSignature;
        const isDefaultUntitledWorkspace = name === localize('Untitled Bot') && saveType === 'unsaved' && isDefaultShell;
        return !isDefaultUntitledWorkspace;
    });

const DashboardBotList = observer(() => {
    const { load_modal, dashboard } = useStore();
    const { setDashboardStrategies, dashboard_strategies } = load_modal;
    const { setStrategySaveType, strategy_save_type, active_tab } = dashboard;
    const { isDesktop } = useDevice();
    const get_first_strategy_info = React.useRef(false);
    const get_instacee = React.useRef(false);

    // Load strategies on component mount
    React.useEffect(() => {
        const loadStrategiesOnMount = async () => {
            const recent_strategies = await getSavedWorkspaces();
            setDashboardStrategies(recent_strategies);
        };
        loadStrategiesOnMount();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Refresh strategies when navigating to dashboard tab.
    React.useEffect(() => {
        if (active_tab === DBOT_TABS.DASHBOARD) {
            const refreshStrategies = async () => {
                const recent_strategies = await getSavedWorkspaces();
                setDashboardStrategies(recent_strategies);
            };
            refreshStrategies();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active_tab]);

    // Refresh strategies when strategy_save_type changes (triggered by save modal popup)
    React.useEffect(() => {
        setStrategySaveType('');
        const getStrategies = async () => {
            const recent_strategies = await getSavedWorkspaces();
            setDashboardStrategies(recent_strategies);
            if (!get_instacee.current) {
                get_instacee.current = true;
            }
        };
        getStrategies();
        //this dependency is used when we use the save modal popup
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [strategy_save_type]);

    React.useEffect(() => {
        if (!dashboard_strategies?.length && !get_first_strategy_info.current) {
            get_first_strategy_info.current = true;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const manageableStrategies = getDashboardManageableStrategies(dashboard_strategies);

    if (!manageableStrategies.length) return null;
    return (
        <div className='bot-list__container'>
            <div className='bot-list__wrapper'>
                <div className='bot-list__title'>
                    <Text size={isDesktop ? 's' : 'xs'} weight='bold'>
                        <Localize i18n_default_text='Your bots:' />
                    </Text>
                </div>
                <div className='bot-list__header'>
                    {HEADERS.map(({ label, className }) => {
                        return (
                            <div className={className} key={label}>
                                <Text size={isDesktop ? 'xs' : 'xxs'} weight='bold'>
                                    {label}
                                </Text>
                            </div>
                        );
                    })}
                </div>
                <div className='bot-list__table'>
                    {manageableStrategies.map((workspace, index) => (
                        <RecentWorkspace
                            key={workspace.id}
                            workspace={workspace}
                            index={index}
                            manageable_count={manageableStrategies.length}
                        />
                    ))}
                </div>
            </div>
            <DeleteDialog />
        </div>
    );
});

export default DashboardBotList;
