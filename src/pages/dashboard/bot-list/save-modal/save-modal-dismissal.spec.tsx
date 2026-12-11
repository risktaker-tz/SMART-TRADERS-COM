import { DBOT_TABS } from '@/constants/bot-contents';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SaveModal from './save-modal';

const mockStore = {
    save_modal: {
        bot_name: 'Audit strategy', button_status: 0, is_save_modal_open: true,
        updateBotName: jest.fn(), validateBotName: () => ({}),
        toggleSaveModal: jest.fn(), onConfirmSave: jest.fn(),
    },
    load_modal: { dashboard_strategies: [] },
    dashboard: { active_tab: DBOT_TABS.BOT_BUILDER },
    google_drive: { is_authorised: false, onDriveConnect: jest.fn() },
    ui: { is_onscreen_keyboard_active: false, setCurrentFocus: jest.fn() },
};
jest.mock('@/hooks/useStore', () => ({ useStore: () => mockStore }));
jest.mock('mobx-react-lite', () => ({ observer: (component: unknown) => component }));
jest.mock('@deriv-com/ui', () => ({ useDevice: () => ({ isMobile: false }) }));
jest.mock('@/components/shared', () => ({ isEmptyObject: (value: object) => Object.keys(value).length === 0 }));
jest.mock('@deriv-com/translations', () => ({ localize: (message: string) => message }));
// Keep the actual Save modal, portal and transition. Form submission and
// persistence are covered separately; this fixture holds the exit clock still.
jest.mock('formik', () => ({ Formik: ({ onSubmit }: { onSubmit: () => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement('button', { onClick: onSubmit }, 'Save');
} }));
jest.mock('@/components/shared_ui/button', () => () => null);
jest.mock('@/components/shared_ui/input', () => () => null);
jest.mock('@/components/shared_ui/radio-group', () => () => null);
jest.mock('@/components/shared_ui/themed-scrollbars', () => () => null);
jest.mock('@/components/shared_ui/mobile-full-page-modal', () => () => null);
jest.mock('@deriv/quill-icons/Illustration', () => new Proxy({}, {
    get: (_target, key) => key === '__esModule' ? true : () => null,
}));
jest.mock('@deriv/quill-icons/LabelPaired', () => new Proxy({}, {
    get: (_target, key) => key === '__esModule' ? true : () => null,
}));
jest.mock('@deriv/quill-icons/Legacy', () => new Proxy({}, {
    get: (_target, key) => key === '__esModule' ? true : () => null,
}));
jest.mock('@/external/bot-skeleton', () => ({
    config: () => ({ default_file_name: 'Untitled Bot' }),
    save_types: { LOCAL: 'local', GOOGLE_DRIVE: 'google_drive' },
}));

beforeEach(() => {
    jest.useFakeTimers();
    const root = document.createElement('div');
    root.id = 'modal_root';
    document.body.appendChild(root);
    mockStore.save_modal.is_save_modal_open = true;
    mockStore.save_modal.onConfirmSave.mockImplementation(async () => {
        mockStore.save_modal.is_save_modal_open = false;
    });
});

afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    document.getElementById('modal_root')?.remove();
    jest.clearAllMocks();
});

it.each(['advanced', 'deriv_default'])(
    'releases the Save portal immediately after success in %s even when exit timers cannot progress', async mode => {
        const workspace = { builder_mode: mode, current_strategy_id: 'audit', savedSetting: 2.75 };
        window.Blockly = { derivWorkspace: workspace } as never;
        const { rerender, unmount } = render(<SaveModal />);
        act(() => { jest.advanceTimersByTime(250); });
        expect(document.querySelector('#modal_root .dc-modal')).not.toBeNull();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Save$/ })); });
        expect(mockStore.save_modal.onConfirmSave).toHaveBeenCalledTimes(1);
        rerender(<SaveModal />);
        // Do not advance the exit clock: a closed dialog must no longer own a backdrop.
        expect(document.querySelector('#modal_root .dc-modal')).toBeNull();
        expect(window.Blockly.derivWorkspace).toBe(workspace);
        expect(workspace.savedSetting).toBe(2.75);
        expect(workspace.builder_mode).toBe(mode);
        unmount();
    }
);
