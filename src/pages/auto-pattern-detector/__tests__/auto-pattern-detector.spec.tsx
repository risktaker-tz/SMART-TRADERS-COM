import { fireEvent, render, screen } from '@testing-library/react';
import AutoPatternDetector from '../auto-pattern-detector';
import { APD_STORAGE_KEY, DEFAULT_APD_CONFIG } from '../configuration';

const mockJournalError = jest.fn();
const mockRuntimeDependencies = jest.fn();
const mockRuntimeStop = jest.fn();
const mockGetReleaseAccess = jest.fn(async () => ({
    sandboxAllowed: true,
    researchAllowed: true,
    influenceAllowed: false,
    reason: 'available' as const,
}));
const mockClient = {
    balance: 10000,
    currency: 'USD',
    loginid: 'VRTC1',
};
const mockJournal = { onError: mockJournalError };

const renderDetector = async () => {
    const view = render(<AutoPatternDetector />);
    await screen.findByRole('checkbox', { name: 'Super Intelligence' });
    return view;
};

jest.mock('@/hooks/useStore', () => ({
    useStore: () => ({
        client: mockClient,
        journal: mockJournal,
        run_panel: undefined,
        summary_card: undefined,
        transactions: undefined,
    }),
}));

jest.mock('../super-intelligence/release-client', () => ({
    getSuperIntelligenceReleaseAccess: () => mockGetReleaseAccess(),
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
        constructor(dependencies: unknown) {
            mockRuntimeDependencies(dependencies);
        }
        dispose() {}
        stop(reason: string) {
            mockRuntimeStop(reason);
        }
        getSummary() {
            return {
                runState: 'stopped',
                sessionId: null,
                startedAt: null,
                stoppedAt: Date.now(),
                stopReason: 'Stopped by user.',
                markets: [],
                activeTrades: 0,
                totalTrades: 0,
                wins: 0,
                losses: 0,
                sessionPnl: 0,
            };
        }
        start() {
            const dependencies = mockRuntimeDependencies.mock.calls.at(-1)?.[0];
            dependencies?.onSummary?.({
                runState: 'scanning',
                sessionId: 'apd-test-session',
                startedAt: Date.now(),
                stoppedAt: null,
                stopReason: null,
                markets: [],
                activeTrades: 0,
                totalTrades: 0,
                wins: 0,
                losses: 0,
                sessionPnl: 0,
            });
            return Promise.resolve();
        }
    },
}));

describe('<AutoPatternDetector /> prediction controls', () => {
    jest.setTimeout(20_000);

    beforeEach(() => {
        localStorage.clear();
        mockJournalError.mockClear();
        mockRuntimeDependencies.mockClear();
        mockRuntimeStop.mockClear();
        mockGetReleaseAccess.mockClear();
    });

    it('connects both optional intelligence controllers to the protected APD runtime', async () => {
        await renderDetector();

        expect(mockRuntimeDependencies).toHaveBeenCalledTimes(1);
        const dependencies = mockRuntimeDependencies.mock.calls[0][0];
        expect(dependencies.intelligence).toBeDefined();
        expect(dependencies.superIntelligence).toBeDefined();
        expect(dependencies.superIntelligence.assessQualifiedSignal).toEqual(expect.any(Function));
    });

    it('enables Even and Odd without crashing or blanking the workspace', async () => {
        const legacyConfig = JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG));
        delete legacyConfig.marketGroups;
        localStorage.setItem(APD_STORAGE_KEY, JSON.stringify(legacyConfig));
        await renderDetector();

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

    it.each(['even', 'odd'])('selects and adds a new %s contract without blanking the workspace', async kind => {
        await renderDetector();

        fireEvent.click(screen.getByRole('button', { name: 'Add contract' }));
        fireEvent.change(screen.getByRole('combobox', { name: 'Contract type' }), { target: { value: kind } });
        fireEvent.click(screen.getByRole('button', { name: 'Add selected contract' }));

        expect(screen.getByRole('heading', { name: 'Auto Pattern Detector' })).toBeVisible();
        expect(screen.getByRole('checkbox', { name: `Disable ${kind === 'even' ? 'Even' : 'Odd'}` })).toBeChecked();
        expect(screen.queryByRole('group', { name: 'Add contract configuration' })).not.toBeInTheDocument();
    });

    it('enables and disables the signal quality filter from a legacy configuration', async () => {
        const legacyConfig = JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG));
        delete legacyConfig.signalQualityFilterEnabled;
        delete legacyConfig.signalQualityMinimumPercent;
        delete legacyConfig.signalQualityMaximumPercent;
        localStorage.setItem(APD_STORAGE_KEY, JSON.stringify(legacyConfig));
        await renderDetector();

        const qualityToggle = screen.getByRole('checkbox', { name: 'Signal quality filter' });
        fireEvent.click(qualityToggle);

        expect(qualityToggle).toBeChecked();
        expect(screen.getByLabelText('Minimum quality (%)')).toBeVisible();
        expect(screen.getByLabelText('Maximum quality (%)')).toBeVisible();

        fireEvent.click(qualityToggle);
        expect(qualityToggle).not.toBeChecked();
        expect(screen.getByRole('heading', { name: 'Auto Pattern Detector' })).toBeVisible();
    });

    it('shows only digit-compatible market controls as enabled toggles by default', async () => {
        await renderDetector();

        expect(screen.queryByRole('checkbox', { name: 'Forex basket' })).not.toBeInTheDocument();
        expect(screen.queryByRole('checkbox', { name: 'Commodity basket' })).not.toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: 'Continuous indices' })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Include 1-second indices' })).toBeChecked();
    });

    it('keeps money management in the compact type, value, trigger, and count format', async () => {
        await renderDetector();

        const mmTypes = screen.getAllByRole('combobox', { name: 'MM type' }) as HTMLSelectElement[];
        expect(mmTypes).toHaveLength(DEFAULT_APD_CONFIG.predictions.length);
        expect(mmTypes.every(select => select.value === 'none')).toBe(true);
        expect(screen.queryByRole('checkbox', { name: 'Apply money management' })).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Multiplier (X)')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Apply')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Activation count')).not.toBeInTheDocument();

        fireEvent.change(mmTypes[0], { target: { value: 'martingale' } });

        expect(screen.getByLabelText('Multiplier (X)')).toBeVisible();
        expect(screen.getByLabelText('Apply')).toBeVisible();
        expect(screen.getByLabelText('Activation count')).toBeVisible();

        fireEvent.change(mmTypes[0], { target: { value: 'none' } });

        expect(screen.queryByLabelText('Multiplier (X)')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Apply')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Activation count')).not.toBeInTheDocument();
    });

    it('stops the APD immediately from its header control', async () => {
        await renderDetector();

        fireEvent.click(screen.getByRole('button', { name: 'Start APD' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

        expect(mockRuntimeStop).toHaveBeenCalledWith('Stopped by user.');
        expect(await screen.findByRole('button', { name: 'Start APD' })).toBeEnabled();
    });

    it('labels the sandbox as virtual-only and keeps advanced evidence collapsed', async () => {
        await renderDetector();

        const superToggle = (await screen.findByRole('checkbox', {
            name: 'Super Intelligence',
        })) as HTMLInputElement;
        const superSection = superToggle.closest('details');
        fireEvent.click(superSection?.querySelector('summary') as HTMLElement);
        if (!superToggle.checked) fireEvent.click(superToggle);

        expect(screen.getByText('Virtual Research Account · Simulation only')).toBeVisible();
        expect(screen.getByText(/It never debits Demo or real accounts/)).toBeVisible();
        expect(screen.getByText('Virtual cash')).toBeVisible();
        expect(screen.getByText('Reserved exposure')).toBeVisible();
        expect(screen.getByText('Virtual equity')).toBeVisible();

        const advancedSummary = screen.getByText('Advanced research evidence');
        expect(advancedSummary.closest('details')).not.toHaveAttribute('open');

        if (superToggle.checked) fireEvent.click(superToggle);
    });
});
