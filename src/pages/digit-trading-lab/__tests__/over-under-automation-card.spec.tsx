// ═══════════════════════════════════════════════════════════════════
// Over & Under Automation workspace — reference-parity and histogram
// mapping tests (defect-repair master prompt §2/§3/§4):
//   • Live Digit Distribution renders the ORIGINAL digit-cycle wheel
//     (ten circular indicators 0–9 with live percentages) and omits
//     ONLY the two auxiliary insight boxes.
//   • Single-side Over default: Major analyses Over 6 data while the
//     purchase prediction is Over 3; Confirmation displays the ACTUAL
//     Over 3 distribution and follows every prediction edit.
//   • Single-side Under default: Major analyses Under 3 data; the
//     purchase prediction is Under 6; Confirmation shows actual
//     Under 6 data.
//   • Edited prediction Over 4 with the analysis barrier left at 6:
//     Major analyses Over 6, Confirmation shows actual Over 4.
//   • Edited MAJOR analysis barrier is respected (never silently
//     forced back to 6) while Confirmation keeps tracking the
//     purchase prediction.
//   • Both mode: two full MAJOR panels — Over and Under — each with
//     its OWN market tag; never a Confirmation panel.
//   • Truthful waiting states — no fabricated circles or bars.
// ═══════════════════════════════════════════════════════════════════

jest.mock('@/components/shared_ui/icon/icon', () => ({
    __esModule: true,
    default: ({ className }: { className?: string }) => <span data-testid='mock-icon' className={className} />,
}));

import { render, screen } from '@testing-library/react';
import { ContractTypeConfig, DEFAULT_CONFIG } from '../digit-trading-engine';
import { createOuaDistributionFromCounts } from '../over-under-automation-engine';
import {
    OverUnderAutomationWorkspace,
    type OuaActiveSelection,
    type OuaActiveSelections,
    type OuaAutomationRuntime,
} from '../over-under-automation-card';

// Integer counts on a 1,000-tick sample — exact percentages.
// digits 0–4 = 97, 96, 97, 97, 95 · digit 5 = 134 · digits 6–9 = 96, 97, 95, 96
const OVER_ELIGIBLE_COUNTS = [97, 96, 97, 97, 95, 134, 96, 97, 95, 96];

const makeConfig = (overrides: Partial<ContractTypeConfig> = {}): ContractTypeConfig => ({
    ...DEFAULT_CONFIG,
    prediction: 'over',
    ...overrides,
});

const selectionOf = (symbol: string, displayName: string, counts: number[] = OVER_ELIGIBLE_COUNTS): OuaActiveSelection => ({
    symbol,
    displayName,
    snapshot: createOuaDistributionFromCounts(
        counts,
        counts.reduce((sum, count) => sum + count, 0),
        1000,
        5,
        Date.now(),
        true,
    ),
    lastDigit: 7,
    recentDigits: [3, 7],
});

const RUNTIME_SINGLE_OVER: OuaAutomationRuntime = {
    running: false,
    switching: false,
    inFlight: false,
    waitingSettlement: false,
    lastReason: null,
    configError: null,
    sides: {
        over: {
            enabled: true,
            marketSymbol: 'R_100',
            marketDisplayName: 'Volatility 100 Index',
            watchOnly: false,
            lastTickAt: null,
            nextStake: null,
        },
        under: {
            enabled: false,
            marketSymbol: null,
            marketDisplayName: null,
            watchOnly: false,
            lastTickAt: null,
            nextStake: null,
        },
    },
};

const renderWorkspace = (overrides: {
    config?: Partial<ContractTypeConfig>;
    activeSelections?: OuaActiveSelections;
    runtime?: OuaAutomationRuntime;
    scannerStatus?: 'idle' | 'loading' | 'scanning';
} = {}) => render(
    <OverUnderAutomationWorkspace
        config={makeConfig(overrides.config)}
        onConfigChange={jest.fn()}
        tickCount={1000}
        activeSelections={overrides.activeSelections ?? { over: selectionOf('R_100', 'Volatility 100 Index'), under: null }}
        signalStatus={{ over: null, under: null }}
        runtime={overrides.runtime ?? RUNTIME_SINGLE_OVER}
        scannerResults={[]}
        scannerStatus={overrides.scannerStatus ?? 'scanning'}
        disconnected={false}
        isRunning={false}
    />,
);

describe('Over & Under Automation workspace — Live Digit Distribution (original parity)', () => {
    it('renders the original ten circular digit indicators 0–9 with live percentages', () => {
        const { container } = renderWorkspace();
        const cells = container.querySelectorAll('.digit-cycle__cell');
        expect(cells.length).toBe(10);
        const digitLabels = Array.from(container.querySelectorAll('.digit-cycle__digit')).map(node => node.textContent);
        expect(digitLabels).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
        // 134/1000 = 13.4% on the divider digit; 95/1000 = 9.5%.
        expect(screen.getByText('13.4%')).toBeInTheDocument();
        expect(screen.getAllByText('9.5%').length).toBe(2);
        // The original two-row wheel + divider structure.
        expect(container.querySelectorAll('.digit-cycle__row').length).toBe(2);
        expect(container.querySelector('.digit-cycle__divider')).toBeInTheDocument();
        // The latest tick's indicator is highlighted.
        expect(container.querySelectorAll('.digit-cycle__cell--active').length).toBe(1);
    });

    it('omits ONLY the two auxiliary insight boxes — never the circles', () => {
        renderWorkspace();
        expect(screen.queryByText('Consistently Gaining')).not.toBeInTheDocument();
        expect(screen.queryByText('Maintaining Distribution')).not.toBeInTheDocument();
        const { container } = renderWorkspace();
        expect(container.querySelectorAll('.digit-cycle__cell').length).toBe(10);
    });

    it('shows a truthful waiting state instead of fabricated circles while no sample exists', () => {
        renderWorkspace({
            activeSelections: { over: null, under: null },
            scannerStatus: 'idle',
        });
        expect(screen.getByText('Scanner off — turn on Scan Eligible Markets to stream a market.')).toBeInTheDocument();
    });
});

describe('Over & Under Automation workspace — histogram mapping table (§3D)', () => {
    it('Over-only default: buy Over 3 — Major analyses Over 6 data, Confirmation shows actual Over 3 data', () => {
        renderWorkspace();
        expect(screen.getByText('Major Histogram')).toBeInTheDocument();
        expect(screen.getByText('Confirmation Histogram')).toBeInTheDocument();
        expect(screen.getAllByText('Predicting Over 3').length).toBe(2); // both panels buy the SAME prediction
        expect(screen.getByText('Analyzing Over 6 data')).toBeInTheDocument();
        expect(screen.getByText('Actual Over 3 data')).toBeInTheDocument();
    });

    it('edited prediction Over 4 (analysis untouched): Major keeps Over 6, Confirmation follows to actual Over 4', () => {
        renderWorkspace({ config: { ouAutomationOverPrediction: 4 } });
        expect(screen.getAllByText('Predicting Over 4').length).toBe(2);
        expect(screen.getByText('Analyzing Over 6 data')).toBeInTheDocument();
        expect(screen.getByText('Actual Over 4 data')).toBeInTheDocument();
    });

    it('edited MAJOR analysis barrier is respected — never silently forced back to 6', () => {
        renderWorkspace({ config: { ouAutomationOverPrediction: 4, ouAutomationOverDataBarrier: 5 } });
        expect(screen.getByText('Analyzing Over 5 data')).toBeInTheDocument();
        // Confirmation always tracks the ACTUAL purchase prediction.
        expect(screen.getByText('Actual Over 4 data')).toBeInTheDocument();
    });

    it('Under-only default: buy Under 6 — Major analyses Under 3 data, Confirmation shows actual Under 6 data', () => {
        renderWorkspace({
            config: { prediction: 'under' },
            activeSelections: { over: null, under: selectionOf('R_100', 'Volatility 100 Index') },
            runtime: {
                ...RUNTIME_SINGLE_OVER,
                sides: {
                    over: { ...RUNTIME_SINGLE_OVER.sides.over, enabled: false, marketSymbol: null, marketDisplayName: null },
                    under: { ...RUNTIME_SINGLE_OVER.sides.under, enabled: true, marketSymbol: 'R_100', marketDisplayName: 'Volatility 100 Index' },
                },
            },
        });
        expect(screen.getByText('Major Histogram')).toBeInTheDocument();
        expect(screen.getByText('Confirmation Histogram')).toBeInTheDocument();
        expect(screen.getAllByText('Predicting Under 6').length).toBe(2);
        expect(screen.getByText('Analyzing Under 3 data')).toBeInTheDocument();
        expect(screen.getByText('Actual Under 6 data')).toBeInTheDocument();
    });

    it('Both mode: two full MAJOR panels on their OWN markets — never a Confirmation panel', () => {
        renderWorkspace({
            config: { ouAutomationBothEnabled: true },
            activeSelections: {
                over: selectionOf('R_100', 'Volatility 100 Index'),
                under: selectionOf('R_10', 'Volatility 10 Index'),
            },
            runtime: {
                ...RUNTIME_SINGLE_OVER,
                sides: {
                    over: RUNTIME_SINGLE_OVER.sides.over,
                    under: { ...RUNTIME_SINGLE_OVER.sides.under, enabled: true, marketSymbol: 'R_10', marketDisplayName: 'Volatility 10 Index' },
                },
            },
        });
        expect(screen.getByText('Over — Major Histogram')).toBeInTheDocument();
        expect(screen.getByText('Under — Major Histogram')).toBeInTheDocument();
        expect(screen.queryByText('Confirmation Histogram')).not.toBeInTheDocument();
        // Each side's panel carries ITS OWN market tag with ITS OWN data.
        expect(screen.getByText('Market: Volatility 100 Index')).toBeInTheDocument();
        expect(screen.getByText('Market: Volatility 10 Index')).toBeInTheDocument();
        expect(screen.getByText('Predicting Over 3')).toBeInTheDocument();
        expect(screen.getByText('Predicting Under 6')).toBeInTheDocument();
        expect(screen.getByText('Analyzing Over 6 data')).toBeInTheDocument();
        expect(screen.getByText('Analyzing Under 3 data')).toBeInTheDocument();
    });
});
