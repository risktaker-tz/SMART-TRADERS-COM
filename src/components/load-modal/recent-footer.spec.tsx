import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useStore } from '@/hooks/useStore';
import RecentFooter from './recent-footer';

jest.mock('@/hooks/useStore', () => ({ useStore: jest.fn() }));
jest.mock('../shared_ui/button', () => ({
    __esModule: true,
    default: ({ onClick }: { onClick: () => void }) => <button onClick={onClick}>Open</button>,
}));

const setup = (open: () => Promise<void>) => {
    const store = {
        load_modal: { loadFileFromRecent: jest.fn(open), toggleLoadModal: jest.fn() },
        dashboard: { setOpenSettings: jest.fn() }, run_panel: { showErrorMessage: jest.fn() },
    };
    (useStore as jest.Mock).mockReturnValue(store);
    render(<RecentFooter />);
    return store;
};

it('keeps the modal open until the canonical strategy load finishes', async () => {
    let release!: () => void;
    const store = setup(() => new Promise(resolve => { release = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(store.load_modal.toggleLoadModal).not.toHaveBeenCalled();
    expect(store.dashboard.setOpenSettings).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(store.load_modal.toggleLoadModal).toHaveBeenCalledTimes(1));
    expect(store.dashboard.setOpenSettings).toHaveBeenCalledTimes(1);
});

it('keeps the modal open and reports a failed load without announcing an import', async () => {
    const store = setup(async () => { throw new Error('Saved source is unavailable'); });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(store.run_panel.showErrorMessage).toHaveBeenCalledWith('Saved source is unavailable'));
    expect(store.load_modal.toggleLoadModal).not.toHaveBeenCalled();
    expect(store.dashboard.setOpenSettings).not.toHaveBeenCalled();
});
