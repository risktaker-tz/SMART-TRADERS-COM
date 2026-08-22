import { fireEvent, render, screen } from '@testing-library/react';
import AutoPatternDetector from '../auto-pattern-detector';
import { APD_STORAGE_KEY, DEFAULT_APD_CONFIG } from '../configuration';

const mockJournalError = jest.fn();

jest.mock('@/hooks/useStore', () => ({
    useStore: () => ({
        client: {
            balance: 10000,
            currency: 'USD',
            loginid: 'VRTC1',
        },
        journal: { onError: mockJournalError },
        run_panel: undefined,
        summary_card: undefined,
        transactions: undefined,
    }),
}));

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: { api: undefined } }));

jest.mock('@/external/bot-skeleton/utils', () => ({
    observer: {
        emit: jest.fn(),
        register: jest.fn(),
        unregister: jest.fn(),
    },
}));

jest.mock('../apd-runtime', () => ({
    APDRuntime: class {
        dispose() {}
        stop() {}
        start() {
            return Promise.resolve();
        }
    },
}));

describe('<AutoPatternDetector /> prediction controls', () => {
    jest.setTimeout(20_000);

    beforeEach(() => {
        localStorage.clear();
        mockJournalError.mockClear();
    });

    it('enables Even and Odd without crashing or blanking the workspace', () => {
        const legacyConfig = JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG));
        delete legacyConfig.marketGroups;
        localStorage.setItem(APD_STORAGE_KEY, JSON.stringify(legacyConfig));
        render(<AutoPatternDetector />);

        const evenToggle = screen.getByRole('checkbox', { name: 'Enable Even' });
        fireEvent.click(evenToggle);
        const oddToggle = screen.getByRole('checkbox', { name: 'Enable Odd' });
        fireEvent.click(oddToggle);

        expect(evenToggle).toBeChecked();
        expect(oddToggle).toBeChecked();
        expect(screen.getByRole('heading', { name: 'Auto Pattern Detector' })).toBeVisible();
        expect(screen.getByText('Even', { selector: 'strong' })).toBeVisible();
        expect(screen.getByText('Odd', { selector: 'strong' })).toBeVisible();
    });

    it.each(['even', 'odd'])('selects and adds a new %s contract without blanking the workspace', kind => {
        render(<AutoPatternDetector />);

        fireEvent.click(screen.getByRole('button', { name: 'Add contract' }));
        fireEvent.change(screen.getByRole('combobox', { name: 'Contract type' }), { target: { value: kind } });
        fireEvent.click(screen.getByRole('button', { name: 'Add selected contract' }));

        expect(screen.getByRole('heading', { name: 'Auto Pattern Detector' })).toBeVisible();
        expect(screen.getByRole('checkbox', { name: `Disable ${kind === 'even' ? 'Even' : 'Odd'}` })).toBeChecked();
        expect(screen.queryByRole('group', { name: 'Add contract configuration' })).not.toBeInTheDocument();
    });
});
