import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useStore } from '@/hooks/useStore';
import { useDevice } from '@deriv-com/ui';
import WorkspaceGroup from './workspace-group';

jest.mock('@/hooks/useStore', () => ({ useStore: jest.fn() }));
jest.mock('@deriv-com/ui', () => ({ useDevice: jest.fn() }));
jest.mock('@/components/bot-notification/bot-notification', () => ({ botNotification: jest.fn() }));
jest.mock('@/utils/protected-bot', () => ({ isProtectedBotWorkspace: () => false, getProtectedBotMessage: () => '' }));
jest.mock('./toolbar-icon', () => ({ __esModule: true, default: ({ icon }: { icon: React.ReactNode }) => icon }));

const makeStore = () => ({
    dashboard: { setPreviewOnPopup: jest.fn(), setChartModalVisibility: jest.fn(), setTradingViewModalVisibility: jest.fn() },
    toolbar: {
        builder_mode: 'advanced', is_mode_switching: false, has_undo_stack: true, has_redo_stack: true,
        onResetClick: jest.fn(), onSortClick: jest.fn(), onUndoClick: jest.fn(), onZoomInOutClick: jest.fn(),
        toggleBuilderMode: jest.fn(),
    },
    load_modal: { toggleLoadModal: jest.fn() }, save_modal: { toggleSaveModal: jest.fn() },
    run_panel: { is_running: false, has_open_contract: false }, blockly_store: { is_loading: false },
});

beforeEach(() => { (useDevice as jest.Mock).mockReturnValue({ isDesktop: true }); });

it('keeps every existing desktop control in order and adds exactly one mode button after Zoom Out', () => {
    (useStore as jest.Mock).mockReturnValue(makeStore());
    render(<WorkspaceGroup />);
    const ids = Array.from(screen.getByTestId('dt_toolbar_group_btn').querySelectorAll('[id^="db-toolbar__"]')).map(node => node.id);
    expect(ids).toEqual([
        'db-toolbar__reset-button', 'db-toolbar__import-button', 'db-toolbar__save-button', 'db-toolbar__sort-button',
        'db-toolbar__charts-button', 'db-toolbar__tradingview-button', 'db-toolbar__undo-button', 'db-toolbar__redo-button',
        'db-toolbar__zoom-in-button', 'db-toolbar__zoom-out', 'db-toolbar__builder-mode',
    ]);
    expect(screen.getAllByRole('button', { name: 'Default Deriv' })).toHaveLength(1);
});

it('supports keyboard activation and labels the return action Advanced in native mode', async () => {
    const store = makeStore();
    store.toolbar.builder_mode = 'deriv_default';
    (useStore as jest.Mock).mockReturnValue(store);
    render(<WorkspaceGroup />);
    const button = screen.getByRole('button', { name: 'Advanced' });
    await userEvent.tab();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.keyboard('{Enter}');
    expect(store.toolbar.toggleBuilderMode).toHaveBeenCalledTimes(1);
});

it.each(['running', 'open contract', 'loading', 'switching'])('disables the switch while %s', async state => {
    const store = makeStore();
    if (state === 'running') store.run_panel.is_running = true;
    if (state === 'open contract') store.run_panel.has_open_contract = true;
    if (state === 'loading') store.blockly_store.is_loading = true;
    if (state === 'switching') store.toolbar.is_mode_switching = true;
    (useStore as jest.Mock).mockReturnValue(store);
    render(<WorkspaceGroup />);
    const button = screen.getByRole('button', { name: 'Default Deriv' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(store.toolbar.toggleBuilderMode).not.toHaveBeenCalled();
});

it('retains the mode switch after Zoom Out with the existing compact mobile controls', () => {
    (useDevice as jest.Mock).mockReturnValue({ isDesktop: false });
    (useStore as jest.Mock).mockReturnValue(makeStore());
    render(<WorkspaceGroup />);
    const ids = Array.from(screen.getByTestId('dt_toolbar_group_btn').querySelectorAll('[id^="db-toolbar__"]')).map(node => node.id);
    expect(ids.slice(-2)).toEqual(['db-toolbar__zoom-out', 'db-toolbar__builder-mode']);
    expect(ids).not.toContain('db-toolbar__charts-button');
    expect(ids).toContain('db-toolbar__undo-button');
    expect(ids).toContain('db-toolbar__save-button');
});
