// ═══════════════════════════════════════════════════════════════════════
// Hybrid Automation — registration, defaults isolation and UI cards
// (blueprint §2/§3/§8/§10.1–§10.3/§10.12/§10.14). Verifies the tool sits
// IMMEDIATELY below the Differs Tool, that Martingale is THIS tool's
// default money management only, that the shared registration points of
// every other tool are untouched, and that the two Hybrid cards render
// honest live-monitor rows (qualified first, disabled markets listed).
// ═══════════════════════════════════════════════════════════════════════

import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { CARD_REGISTRY } from '../card-reorder';
import { TRADING_LAB_CONTRACT_TYPE_OPTIONS } from '../matches-tool-engine';
import { DEFAULT_CONFIG, loadAllConfigs, type ContractTypeConfig } from '../digit-trading-engine';
import {
    buildHybridAutomationDefaultConfig,
    resetHybridCardOrder,
    resetHybridFoldStates,
} from '../hybrid-automation-reset';
import { HybridAutomationWorkspace, HybridMonitorCard, HybridPredictionSettingsCard } from '../hybrid-automation-card';
import type { HybridControllerSnapshot } from '../hybrid-automation-controller';
import type { HybridMonitorEntry } from '../hybrid-automation-engine';

afterEach(() => {
    localStorage.clear();
});

describe('Hybrid Automation registration (blueprint §10.1)', () => {
    it('appears IMMEDIATELY below Differs Tool in the tool list; every other entry keeps its position', () => {
        const labels = TRADING_LAB_CONTRACT_TYPE_OPTIONS.map(option => option.value);
        const differsIndex = labels.indexOf('differs_tool');
        expect(labels[differsIndex + 1]).toBe('hybrid_automation');
        // The neighbours are exactly where they were.
        expect(labels[differsIndex - 1]).toBe('matches_tool');
        expect(labels[differsIndex + 2]).toBe('signal_seeker');
        expect(labels[0]).toBe('over_under');
        expect(labels[1]).toBe('over_under_automation');
    });

    it('registers the five-card layout with the Live Monitor directly below Market Category', () => {
        const entry = CARD_REGISTRY.hybrid_automation;
        expect(entry).toBeDefined();
        expect(entry.defaults).toEqual([
            'trade_settings',
            'start_stop',
            'hybrid_status',
            'market_category',
            'hybrid_predictions',
            'hybrid_monitor',
        ]);
        expect(entry.titles.hybrid_status).toBe('Hybrid Automation');
        expect(entry.titles.market_category).toBe('Market Category');
        // Prediction Settings occupies the slot DIRECTLY ABOVE the Live
        // Markets ranking — the same slot the retired Live Digit
        // Distribution card held (surgical update §1/§2).
        expect(entry.titles.hybrid_predictions).toBe('Prediction Settings');
        expect(entry.defaults.indexOf('hybrid_predictions')).toBe(entry.defaults.indexOf('hybrid_monitor') - 1);
        expect(entry.defaults).not.toContain('hybrid_distribution');
        expect(entry.titles.hybrid_monitor).toBe('Live Market Qualification Monitor');
        // Other tools' registry entries are untouched.
        expect(CARD_REGISTRY.signal_seeker.defaults[0]).toBe('trade_settings');
        expect(CARD_REGISTRY.signal_seeker.titles.auto_market_monitor).toBe('Market Category');
        expect(CARD_REGISTRY.differs_tool.defaults[0]).toBe('main');
    });
});

describe('Hybrid Automation money-management default isolation (blueprint §1.3/§8/§10.3)', () => {
    it('defaults to Martingale for Hybrid ONLY — every other tool keeps its own default', () => {
        expect(DEFAULT_CONFIG.mmType).toBe('none');
        const defaults = buildHybridAutomationDefaultConfig();
        expect(defaults.mmType).toBe('martingale');
        expect(defaults.hybridOverBarrier).toBe(2);
        expect(defaults.hybridUnderBarrier).toBe(8);
        expect(defaults.hybridOverMinStreak).toBe(3);
        expect(defaults.hybridUnderMinStreak).toBe(2);
    });

    it('loadAllConfigs: first use gives Hybrid Martingale; a stored user choice always wins', () => {
        // First use — no stored blob: Hybrid starts on Martingale while
        // the Differs Tool keeps its own defaults.
        const fresh = loadAllConfigs();
        expect(fresh.hybrid_automation.mmType).toBe('martingale');
        expect(fresh.hybrid_automation.hybridOverBarrier).toBe(2);
        expect(fresh.hybrid_automation.hybridUnderBarrier).toBe(8);
        expect(fresh.hybrid_automation.hybridOverMinStreak).toBe(3);
        expect(fresh.hybrid_automation.hybridUnderMinStreak).toBe(2);
        expect(fresh.differs_tool.mmType).toBe('none');

        // A stored user choice (any supported MM method) is preserved.
        const stored = {
            hybrid_automation: { ...(fresh.hybrid_automation as ContractTypeConfig), mmType: 'stake_list' },
        };
        localStorage.setItem('digit_trading_lab_config', JSON.stringify(stored));
        const reloaded = loadAllConfigs();
        expect(reloaded.hybrid_automation.mmType).toBe('stake_list');
    });
});

describe('Hybrid reset isolation (blueprint §2)', () => {
    it('resetHybridFoldStates touches only the Hybrid fold base', () => {
        localStorage.setItem('dtl_hybrid_fold::CR90000000::hybrid_status', '0');
        localStorage.setItem('dtl_hybrid_fold::CR90000000::unknown_card', '1');
        localStorage.setItem('dtl_ss_fold::CR90000000::signal_config', '1');
        resetHybridFoldStates('dtl_hybrid_fold::CR90000000');
        expect(localStorage.getItem('dtl_hybrid_fold::CR90000000::hybrid_status')).toBe('1');
        expect(localStorage.getItem('dtl_hybrid_fold::CR90000000::unknown_card')).toBeNull();
        // Signal Seeker's fold state is untouched.
        expect(localStorage.getItem('dtl_ss_fold::CR90000000::signal_config')).toBe('1');
    });

    it('resetHybridCardOrder removes only the Hybrid views from the order blob', () => {
        localStorage.setItem(
            'digit_trading_lab_card_order.v1',
            JSON.stringify({ hybrid_automation: ['main'], 'hybrid_automation::CR1': ['main'], signal_seeker: ['main'] })
        );
        resetHybridCardOrder('CR1');
        const stored = JSON.parse(localStorage.getItem('digit_trading_lab_card_order.v1') ?? '{}');
        expect(stored.hybrid_automation).toBeUndefined();
        expect(stored['hybrid_automation::CR1']).toBeUndefined();
        expect(stored.signal_seeker).toEqual(['main']);
    });
});

// ───────────── UI cards ─────────────

const idleSnapshot = (overrides: Partial<HybridControllerSnapshot> = {}): HybridControllerSnapshot => ({
    running: false,
    phase: 'STOPPED',
    runState: 'Stopped',
    marketSymbol: null,
    marketName: null,
    contractType: null,
    barrier: null,
    stake: null,
    waitingForSettlement: false,
    purchaseInFlight: false,
    lastResult: null,
    recent: [],
    eligibleCount: 3,
    excludedMarket: null,
    reason: 'No qualified breakout yet — monitoring all enabled markets.',
    lastDigit: null,
    ...overrides,
});

const expand = (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`expand ${title}`, 'i') }));
};

describe('HybridAutomationWorkspace (blueprint §2.4/§6)', () => {
    it('renders the run state, contract, rotation exclusion and the recovery barrier editors', () => {
        render(
            <HybridAutomationWorkspace
                snapshot={idleSnapshot({
                    running: true,
                    phase: 'SCANNING_RECOVERY',
                    runState: 'Scanning Recovery',
                    contractType: 'DIGITOVER',
                    barrier: 2,
                    stake: 0.35,
                    excludedMarket: 'R_10',
                    lastResult: { outcome: 'LOSS', profit: -0.35, symbol: 'R_10' },
                })}
                currency='USD'
                overBarrier={2}
                underBarrier={7}
                onOverBarrierChange={() => undefined}
                onUnderBarrierChange={() => undefined}
                onReset={() => undefined}
                resetBlocked={false}
            />
        );
        expand('Hybrid Automation');
        expect(screen.getAllByText('SCANNING RECOVERY').length).toBeGreaterThan(0);
        expect(screen.getAllByText(/DIGITOVER 2/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/LOSS -0\.35/).length).toBeGreaterThan(0);
        expect(screen.getByText('Reset to Defaults')).toBeEnabled();
    });

    it('shows an honest waiting reason and a pending trade as PENDING', () => {
        render(
            <HybridAutomationWorkspace
                snapshot={idleSnapshot({
                    recent: [
                        {
                            seq: 1,
                            symbol: 'R_20',
                            marketName: 'Market R_20',
                            kind: 'differs',
                            contractType: 'DIGITDIFF',
                            barrier: 0,
                            stake: 0.35,
                            pattern: 'A',
                            profit: null,
                            outcome: 'PENDING',
                        },
                    ],
                })}
                currency='USD'
                overBarrier={2}
                underBarrier={7}
                onOverBarrierChange={() => undefined}
                onUnderBarrierChange={() => undefined}
                onReset={() => undefined}
                resetBlocked={false}
            />
        );
        expand('Hybrid Automation');
        const logText = document.querySelector('.dtl__ss-log')?.textContent ?? '';
        expect(logText).toContain('PENDING');
        expect(logText).toContain('Pattern A');
    });
});

describe('HybridMonitorCard — Live Market Qualification Monitor (blueprint §3/§10.12)', () => {
    const qualified: HybridMonitorEntry = {
        symbol: 'R_10',
        displayName: 'Volatility 10 Index',
        enabled: true,
        status: 'qualified',
        ready: true,
        lastDigit: 0,
        observedAt: Date.now(),
        sampleSize: 160,
        topThree: [
            { digit: 1, count: 30, percentage: 18.8 },
            { digit: 2, count: 30, percentage: 18.8 },
            { digit: 3, count: 20, percentage: 12.5 },
        ],
        leastDigit: 0,
        leastPercentage: 3.1,
        pattern: 'A',
        breakoutState: 'ready',
        overStreak: 0,
        underStreak: 0,
        differsEligible: true,
        recoveryEligible: false,
        reason: 'Top-two rank tie (Pattern A)',
    };
    const disabled: HybridMonitorEntry = {
        symbol: 'R_90',
        displayName: 'Jump 90 Index',
        enabled: false,
        status: 'not_qualified',
        ready: false,
        lastDigit: null,
        observedAt: 0,
        sampleSize: 0,
        topThree: [],
        leastDigit: null,
        leastPercentage: 0,
        pattern: null,
        breakoutState: 'absent',
        overStreak: 0,
        underStreak: 0,
        differsEligible: false,
        recoveryEligible: false,
        reason: 'Disabled / Not monitored',
    };
    const waiting: HybridMonitorEntry = {
        ...qualified,
        symbol: 'R_25',
        displayName: 'Volatility 25 Index',
        status: 'near',
        pattern: null,
        breakoutState: 'in_progress',
        differsEligible: false,
        reason: 'Top-three gap 4 count(s) from a tie',
    };

    it('renders qualified rows first with pattern, least digit and breakout state', () => {
        render(
            <HybridMonitorCard
                entries={[disabled, waiting, qualified]}
                statusText='1/3 enabled markets streaming — 1000-tick windows'
                emptyMessage='none'
            />
        );
        expand('Live Market Qualification Monitor');
        const rows = screen.getAllByText(/Volatility (10|25) Index|Jump 90 Index/);
        // Qualified first, then closest-to-qualifying, disabled last.
        expect(rows[0].textContent).toContain('Volatility 10 Index');
        expect(rows[1].textContent).toContain('Volatility 25 Index');
        expect(rows[2].textContent).toContain('Jump 90 Index');
        expect(screen.getAllByText('READY').length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Pattern A — top-two tie|A — top-two tie/).length).toBeGreaterThan(0);
    });

    it('lists disabled markets as Disabled / Not monitored instead of hiding them', () => {
        render(<HybridMonitorCard entries={[qualified, disabled]} statusText='' emptyMessage='none' />);
        expand('Live Market Qualification Monitor');
        expect(screen.getAllByText('DISABLED / NOT MONITORED').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Disabled / Not monitored').length).toBeGreaterThan(0);
    });

    it('shows the honest empty state when no market streams yet', () => {
        render(
            <HybridMonitorCard entries={[]} statusText='0/0 enabled markets streaming' emptyMessage='No markets yet.' />
        );
        expand('Live Market Qualification Monitor');
        expect(screen.getAllByText('No markets yet.').length).toBeGreaterThan(0);
    });

    it('renders the ranking statuses (Qualified / Near / Disconnected badges)', () => {
        const disconnected: HybridMonitorEntry = {
            ...qualified,
            symbol: 'R_30',
            displayName: 'Jump 30 Index',
            status: 'disconnected',
            pattern: null,
            observedAt: Date.now() - 60_000,
        };
        render(
            <HybridMonitorCard entries={[qualified, waiting, disabled, disconnected]} statusText='' emptyMessage='' />
        );
        expand('Live Market Qualification Monitor');
        expect(screen.getAllByText('Qualified').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Near Qualification').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Disconnected').length).toBeGreaterThan(0);
    });
});

describe('Live Market Monitor — live last digit + entry-trigger highlight (surgical update §2)', () => {
    const row = (over: Partial<HybridMonitorEntry>): HybridMonitorEntry => ({
        symbol: 'R_10',
        displayName: 'Volatility 10 Index',
        enabled: true,
        status: 'qualified',
        ready: true,
        lastDigit: 0,
        observedAt: Date.now(),
        sampleSize: 500,
        topThree: [],
        leastDigit: 0,
        leastPercentage: 2.1,
        pattern: null,
        breakoutState: 'absent',
        overStreak: 0,
        underStreak: 0,
        differsEligible: false,
        recoveryEligible: false,
        reason: 'Waiting',
        ...over,
    });

    it('shows each market’s LIVE last digit and highlights it when it matches the entry-trigger digit', () => {
        // leastDigit 0 and lastDigit 0 → highlighted; a second market on
        // a different stream does NOT light up (per-market isolation).
        const other = row({ symbol: 'R_20', displayName: 'Volatility 20 Index', leastDigit: 4, lastDigit: 7 });
        render(<HybridMonitorCard entries={[row({}), other]} statusText='' emptyMessage='' />);
        expand('Live Market Qualification Monitor');
        const hits = document.querySelectorAll('.dtl__hy-lastdigit--hit');
        expect(hits.length).toBe(1);
        expect(hits[0].textContent).toContain('0');
        expect(hits[0].getAttribute('title')).toContain('matches entry-trigger digit 0');
    });

    it('clears the highlight when the live digit no longer matches the trigger digit', () => {
        render(<HybridMonitorCard entries={[row({ lastDigit: 5 })]} statusText='' emptyMessage='' />);
        expand('Live Market Qualification Monitor');
        expect(document.querySelectorAll('.dtl__hy-lastdigit--hit').length).toBe(0);
        const chip = document.querySelector('.dtl__hy-lastdigit');
        expect(chip?.textContent).toContain('5');
        expect(chip?.getAttribute('title')).toBe('Live digit 5');
    });

    it('shows an honest dash before the first live tick arrives', () => {
        render(<HybridMonitorCard entries={[row({ lastDigit: null })]} statusText='' emptyMessage='' />);
        expand('Live Market Qualification Monitor');
        const chip = document.querySelector('.dtl__hy-lastdigit');
        expect(chip?.textContent).toContain('–');
        expect(chip?.getAttribute('title')).toBe('Waiting for the first live tick');
    });
});

describe('Prediction Settings — compact four-field card (thresholds task §1/§3)', () => {
    const noop = () => undefined;
    const renderCard = (
        overrides: {
            onOverBarrierChange?: (digit: number) => void;
            onUnderBarrierChange?: (digit: number) => void;
            onOverMinStreakChange?: (minDigits: number) => void;
            onUnderMinStreakChange?: (minDigits: number) => void;
        } = {}
    ) =>
        render(
            <HybridPredictionSettingsCard
                overBarrier={2}
                underBarrier={8}
                overMinStreak={3}
                underMinStreak={2}
                onOverBarrierChange={overrides.onOverBarrierChange ?? noop}
                onUnderBarrierChange={overrides.onUnderBarrierChange ?? noop}
                onOverMinStreakChange={overrides.onOverMinStreakChange ?? noop}
                onUnderMinStreakChange={overrides.onUnderMinStreakChange ?? noop}
            />
        );

    it('shows ONLY the four essential fields with (?) hint icons — no descriptive paragraphs (thresholds task §3)', () => {
        renderCard();
        expand('Prediction Settings');
        for (const label of ['Over Prediction', 'Over Minimum Digits', 'Under Prediction', 'Under Minimum Digits']) {
            expect(screen.getAllByText(label).length).toBeGreaterThan(0);
        }
        // Every explanation lives behind a (?) hint icon beside its
        // field (QuestionHint buttons).
        expect(screen.getAllByLabelText('What is "Over Prediction" for?').length).toBeGreaterThan(0);
        expect(screen.getAllByLabelText('What is "Over Minimum Digits" for?').length).toBeGreaterThan(0);
        expect(screen.getAllByLabelText('What is "Under Prediction" for?').length).toBeGreaterThan(0);
        expect(screen.getAllByLabelText('What is "Under Minimum Digits" for?').length).toBeGreaterThan(0);
        // The old visible descriptive paragraph is gone.
        expect(screen.queryByText(/consecutive digits strictly below/)).toBeNull();
        expect(screen.queryByText(/buys DIGITOVER/)).toBeNull();
    });

    it('prediction changes flow through to the callbacks — only valid digits offered (prediction settings §1)', () => {
        const onOver = jest.fn();
        const onUnder = jest.fn();
        renderCard({ onOverBarrierChange: onOver, onUnderBarrierChange: onUnder });
        expand('Prediction Settings');
        fireEvent.click(screen.getByLabelText('Over Prediction'));
        fireEvent.click(screen.getByText('Over 3'));
        expect(onOver).toHaveBeenCalledWith(3);
        fireEvent.click(screen.getByLabelText('Under Prediction'));
        fireEvent.click(screen.getByText('Under 6'));
        expect(onUnder).toHaveBeenCalledWith(6);
        // Impossible values are not offered: Over spans 1–7, Under 2–8.
        fireEvent.click(screen.getByLabelText('Over Prediction'));
        expect(screen.queryByText('Over 8')).toBeNull();
        expect(screen.queryByText('Over 9')).toBeNull();
        expect(screen.getByText('Over 7')).toBeTruthy();
        fireEvent.click(screen.getByLabelText('Under Prediction'));
        expect(screen.queryByText('Under 1')).toBeNull();
        expect(screen.queryByText('Under 9')).toBeNull();
        expect(screen.getByText('Under 2')).toBeTruthy();
    });

    it('minimum-digit thresholds are editable numerical inputs wired to the callbacks (thresholds task §1/§2)', () => {
        const onOverMin = jest.fn();
        const onUnderMin = jest.fn();
        renderCard({ onOverMinStreakChange: onOverMin, onUnderMinStreakChange: onUnderMin });
        expand('Prediction Settings');
        const overMin = screen.getByLabelText('Over Minimum Digits') as HTMLInputElement;
        expect(overMin.value).toBe('3');
        fireEvent.change(overMin, { target: { value: '5' } });
        expect(onOverMin).toHaveBeenCalledWith(5);
        const underMin = screen.getByLabelText('Under Minimum Digits') as HTMLInputElement;
        expect(underMin.value).toBe('2');
        fireEvent.change(underMin, { target: { value: '1' } });
        expect(onUnderMin).toHaveBeenCalledWith(1);
    });
});
