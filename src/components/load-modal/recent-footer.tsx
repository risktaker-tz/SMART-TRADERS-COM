import { observer } from 'mobx-react-lite';
import { NOTIFICATION_TYPE } from '@/components/bot-notification/bot-notification-utils';
import { useStore } from '@/hooks/useStore';
import { localize } from '@deriv-com/translations';
import Button from '../shared_ui/button';

const RecentFooter = observer(() => {
    const { load_modal, dashboard, run_panel } = useStore();
    const { is_open_button_loading, is_open_button_disabled, loadFileFromRecent, toggleLoadModal } = load_modal;
    const { setOpenSettings } = dashboard;

    return (
        <Button
            text={localize('Open')}
            onClick={async () => {
                try {
                    await loadFileFromRecent();
                    toggleLoadModal();
                    setOpenSettings(NOTIFICATION_TYPE.BOT_IMPORT);
                } catch (error) {
                    run_panel.showErrorMessage(error instanceof Error ? error.message : String(error));
                }
            }}
            is_loading={is_open_button_loading}
            has_effect
            primary
            large
            disabled={is_open_button_disabled}
        />
    );
});

export default RecentFooter;
