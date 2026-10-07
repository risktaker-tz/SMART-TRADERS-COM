import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockGetSummary = jest.fn();
const mockListEntries = jest.fn();
const mockExportJournal = jest.fn();
const mockDeleteJournal = jest.fn();

jest.mock('@/services/copy-trading-service', () => ({
    getCopyTradingJournalSummary: (...args: unknown[]) => mockGetSummary(...args),
    listCopyTradingJournalEntries: (...args: unknown[]) => mockListEntries(...args),
    exportCopyTradingJournal: (...args: unknown[]) => mockExportJournal(...args),
    deleteCopyTradingJournal: (...args: unknown[]) => mockDeleteJournal(...args),
}));

jest.mock('@/components/shared_ui/button', () => ({
    __esModule: true,
    default: ({ text, onClick, is_disabled }: { text: string; onClick?: () => void; is_disabled?: boolean }) => (
        <button type='button' onClick={onClick} disabled={is_disabled}>
            {text}
        </button>
    ),
}));

jest.mock('@/components/shared_ui/text', () => ({
    __esModule: true,
    default: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
        <span className={className}>{children}</span>
    ),
}));

import type { CopyTradingCopierCredential, CopyTradingJournalEntry } from '@/services/copy-trading-service';
import CopyTradingJournal from '../copy-trading-journal';

const summary = {
    overall: [
        { currency: 'USD', account_type: 'real', copied: 8, failed: 1, won: 6, lost: 2, profit: 12.5 },
        { currency: 'USD', account_type: 'demo', copied: 3, failed: 0, won: 3, lost: 0, profit: 10 },
    ],
    by_account: [
        {
            copier_loginid: 'CRFOLLOW1',
            account_type: 'real',
            currency: 'USD',
            copied: 8,
            failed: 1,
            won: 6,
            lost: 2,
            profit: 12.5,
        },
        {
            copier_loginid: 'CRDEMO01',
            account_type: 'demo',
            currency: 'USD',
            copied: 3,
            failed: 0,
            won: 3,
            lost: 0,
            profit: 10,
        },
    ],
    by_contract_type: [
        {
            copier_loginid: 'CRFOLLOW1',
            contract_type: 'CALL',
            currency: 'USD',
            account_type: 'real',
            copied: 5,
            failed: 1,
            won: 4,
            lost: 1,
            profit: 8,
        },
        {
            copier_loginid: 'CRFOLLOW1',
            contract_type: 'MULTUP',
            currency: 'USD',
            account_type: 'real',
            copied: 3,
            failed: 0,
            won: 2,
            lost: 1,
            profit: 4.5,
        },
    ],
};

const credentials: CopyTradingCopierCredential[] = [
    {
        id: 'credential-1',
        copier_loginid: 'CRFOLLOW1',
        copier_account_type: 'real',
        copier_currency: 'USD',
        is_enabled: true,
        last_validated_at: '',
        updated_at: '',
    },
    {
        id: 'credential-2',
        copier_loginid: 'CRDEMO01',
        copier_account_type: 'demo',
        copier_currency: 'USD',
        is_enabled: true,
        last_validated_at: '',
        updated_at: '',
    },
];

const entries: CopyTradingJournalEntry[] = [
    {
        id: 'journal-1',
        copier_loginid: 'CRFOLLOW1',
        copier_account_type: 'real',
        copier_currency: 'USD',
        source_transaction_id: 'tx-1',
        contract_type: 'CALL',
        symbol: 'R_100',
        stake: 1,
        buy_price: 1,
        currency: 'USD',
        status: 'copied',
        outcome: 'won',
        profit: 1.85,
        payout: 1.85,
        contract_id: '123',
        transaction_id: '777',
        error_code: '',
        error_message: '',
        settled_at: '2026-01-01T10:00:00.000Z',
        created_at: '2026-01-01T10:00:00.000Z',
    },
    {
        id: 'journal-2',
        copier_loginid: 'CRDEMO01',
        copier_account_type: 'demo',
        copier_currency: 'USD',
        source_transaction_id: 'tx-2',
        contract_type: 'MULTUP',
        symbol: 'R_100',
        stake: 5,
        buy_price: 5,
        currency: 'USD',
        status: 'copied',
        outcome: 'open',
        profit: null,
        payout: null,
        contract_id: '456',
        transaction_id: '888',
        error_code: '',
        error_message: '',
        settled_at: null,
        created_at: '2026-01-01T11:00:00.000Z',
    },
];

beforeEach(() => {
    jest.clearAllMocks();
    mockGetSummary.mockResolvedValue({ summary, synced_at: '2026-01-01T12:00:00.000Z', settled: 0, pending: 0 });
    mockListEntries.mockResolvedValue({ entries });
    mockExportJournal.mockResolvedValue({ entries, exported_at: '2026-01-01T12:00:00.000Z', days: 90 });
    mockDeleteJournal.mockResolvedValue({ deleted: true });
});

describe('Copy Trading activity journal', () => {
    it('shows the aggregated P/L and performance strip across all copy accounts', async () => {
        render(<CopyTradingJournal credentials={credentials} />);

        await waitFor(() => expect(mockGetSummary).toHaveBeenCalledTimes(1));
        expect(screen.getByText('Copied')).toBeInTheDocument();
        expect(screen.getByText('11')).toBeInTheDocument(); // 8 real + 3 demo copied
        expect(screen.getByText('9')).toBeInTheDocument(); // won
        expect(screen.getByText('2')).toBeInTheDocument(); // lost
        expect(screen.getByText('81.8%')).toBeInTheDocument(); // win rate
        expect(screen.getByText('+22.5 USD')).toBeInTheDocument(); // aggregated P/L per currency
    });

    it('lists every copy account with its own demo/real stats', async () => {
        render(<CopyTradingJournal credentials={credentials} />);

        await waitFor(() => expect(screen.getByText('Copy account #1 · CRFOLLOW1')).toBeInTheDocument());
        expect(screen.getByText('Copy account #2 · CRDEMO01')).toBeInTheDocument();
        expect(screen.getByText('REAL · USD')).toBeInTheDocument();
        expect(screen.getByText('DEMO · USD')).toBeInTheDocument();
        expect(screen.getByText('8 copied · 6W · 2L · 75.0%')).toBeInTheDocument();
        // The translations test-mock renders a literal 0 value as its
        // placeholder, so match the demo stats line loosely here.
        expect(screen.getByText(/3 copied · 3W .* 100\.0%/)).toBeInTheDocument();
    });

    it('shows per-contract-type performance with win rate and P/L', async () => {
        render(<CopyTradingJournal credentials={credentials} />);

        await waitFor(() => expect(screen.getByText('Performance by contract type')).toBeInTheDocument());
        expect(screen.getByText('CALL')).toBeInTheDocument();
        expect(screen.getByText('5 copied · 1 failed')).toBeInTheDocument();
        expect(screen.getByText('4W · 1L · 80.0%')).toBeInTheDocument();
        expect(screen.getByText('MULTUP')).toBeInTheDocument();
    });

    it('renders recent journal records with demo/real context and outcomes', async () => {
        render(<CopyTradingJournal credentials={credentials} />);

        await waitFor(() => expect(screen.getByText('CALL · R_100')).toBeInTheDocument());
        expect(screen.getByText('MULTUP · R_100')).toBeInTheDocument();
        expect(screen.getAllByText('Won').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('Open')).toBeInTheDocument();
        expect(screen.getByText('+1.85 USD')).toBeInTheDocument();
        // The demo record carries the demo account loginid — environments are
        // distinguishable on every row.
        expect(screen.getByText(/DEMO · CRDEMO01/)).toBeInTheDocument();
    });

    it('shows the demo-only aggregate when the demo filter is active', async () => {
        render(<CopyTradingJournal credentials={credentials} />);

        await waitFor(() => expect(screen.getByText('All')).toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: 'DEMO' }));

        // The scope re-requests aggregates (mount + filter change).
        await waitFor(() => expect(mockGetSummary).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(mockListEntries).toHaveBeenLastCalledWith({ account_type: 'demo' }, 15, 0));
        // Overall strip now reflects demo rows only: 3 copied / 3 won / 100%.
        expect(screen.getAllByText('3').length).toBeGreaterThanOrEqual(2);
        expect(screen.getByText('100.0%')).toBeInTheDocument();
    });

    it('opens an individual copy account journal scoped to that account', async () => {
        render(<CopyTradingJournal credentials={credentials} />);

        await waitFor(() => expect(screen.getByText('Copy account #1 · CRFOLLOW1')).toBeInTheDocument());
        fireEvent.click(screen.getAllByRole('button', { name: 'View journal' })[0]);

        await waitFor(() => expect(mockListEntries).toHaveBeenLastCalledWith({ copier_loginid: 'CRFOLLOW1' }, 15, 0));
        expect(mockGetSummary).toHaveBeenLastCalledWith({ copier_loginid: 'CRFOLLOW1' });
        // Back navigation restores the all-accounts view.
        fireEvent.click(screen.getByRole('button', { name: /All copy accounts/ }));
        await waitFor(() => expect(mockListEntries).toHaveBeenLastCalledWith({}, 15, 0));
    });

    it('downloads the journal as a CSV file for the current scope', async () => {
        const createObjectURL = jest.fn(() => 'blob:journal');
        const revokeObjectURL = jest.fn();
        URL.createObjectURL = createObjectURL;
        URL.revokeObjectURL = revokeObjectURL;
        const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

        render(<CopyTradingJournal credentials={credentials} />);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Download CSV' })).toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));

        await waitFor(() => expect(mockExportJournal).toHaveBeenCalledWith({}));
        expect(createObjectURL).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:journal');
        clickSpy.mockRestore();
    });

    it('deletes only historical journal records after an explicit confirmation', async () => {
        const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);

        render(<CopyTradingJournal credentials={credentials} />);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Clear journal' })).toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: 'Clear journal' }));

        await waitFor(() => expect(mockDeleteJournal).toHaveBeenCalledWith({}));
        // Confirmation explicitly says only historical activity is removed.
        expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Only historical activity is deleted'));
        // The view refreshes after deletion.
        await waitFor(() => expect(mockListEntries).toHaveBeenCalledTimes(2));
        confirmSpy.mockRestore();
    });

    it('keeps journal records when the trader dismisses the deletion confirmation', async () => {
        const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);

        render(<CopyTradingJournal credentials={credentials} />);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Clear journal' })).toBeInTheDocument());
        fireEvent.click(screen.getByRole('button', { name: 'Clear journal' }));

        expect(mockDeleteJournal).not.toHaveBeenCalled();
        confirmSpy.mockRestore();
    });

    it('shows an empty state before any replication happened', async () => {
        mockGetSummary.mockResolvedValue({
            summary: { overall: [], by_account: [], by_contract_type: [] },
            synced_at: null,
            settled: 0,
            pending: 0,
        });
        mockListEntries.mockResolvedValue({ entries: [] });

        render(<CopyTradingJournal credentials={[]} />);

        await waitFor(() => expect(screen.getByText(/No journal records yet/)).toBeInTheDocument());
    });
});
