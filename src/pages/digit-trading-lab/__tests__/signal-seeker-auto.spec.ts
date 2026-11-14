// ═══════════════════════════════════════════════════════════════════════
// SIGNAL SEEKER AUTO — dual-series implementation tests (dual-series
// master spec §14). Series A/B selection and locking (§3, §8.1, §10),
// exact §9 rotation in both filter modes, §6.1 pointer-pair consumption,
// §6.2 unsatisfiable breakout surfacing, and §12/§14.4 persistence
// migration (Series A saved values survive; Series B initializes from
// its defaults; the filter default is OFF and saved choices win).
// ═══════════════════════════════════════════════════════════════════════

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import {
    calculateNextStake,
    type ContractTypeConfig,
    DEFAULT_CONFIG,
    DEFAULT_SESSION,
    type DigitContractPurchaseResult,
    evaluateSessionRiskStops,
    isPurchaseBlocked,
    loadAllConfigs,
    processTradeResult,
    type SessionState,
    shouldRetryPurchaseAttempt,
} from '../digit-trading-engine';
import {
    createSignalSeekerController,
    type SignalSeekerCallbacks,
    type SignalSeekerController,
    type SignalSeekerControllerSnapshot,
    type SignalSeekerEngineDeps,
    type SignalSeekerPurchaseParams,
} from '../signal-seeker-controller';
import { SIGNAL_SEEKER_SERIES_B_BARRIERS, SIGNAL_SEEKER_SERIES_B_SIDES } from '../signal-seeker-strategy';

const STORAGE_KEY = 'digit_trading_lab_config';

type SettlementEntry = {
    contractId: string;
    onSettled: (profit: number, data: Record<string, unknown> | null) => void;
};

const makeConfig = (overrides: Partial<ContractTypeConfig> = {}): ContractTypeConfig => ({
    ...DEFAULT_CONFIG,
    takeProfit: 0,
    stopLoss: 0,
    tradeLimit: 0,
    purchaseDuration: 1,
    durationUnit: 't',
    marketQualificationFilter: false,
    ...overrides,
    predictionBarriers: { ...DEFAULT_CONFIG.predictionBarriers, ...overrides.predictionBarriers },
    predictionSides: { ...DEFAULT_CONFIG.predictionSides, ...overrides.predictionSides },
    predictionBarriersB: { ...DEFAULT_CONFIG.predictionBarriersB, ...overrides.predictionBarriersB },
    predictionSidesB: { ...DEFAULT_CONFIG.predictionSidesB, ...overrides.predictionSidesB },
});

const makeSession = (config: ContractTypeConfig, balance = 1000): SessionState => ({
    ...DEFAULT_SESSION,
    isRunning: true,
    currentStake: calculateNextStake(config, DEFAULT_SESSION, balance),
});

const acceptedResult = (stake: number, id: string) => ({
    contract_id: id,
    buy_price: stake,
    payout: stake * 2,
    balance_after: 1000 - stake,
    buy_time: 1700000000,
    transaction_ids: { buy: Number(String(id).replace(/\D/g, '')) || 1 },
});

const errorResult = (message: string) => ({
    contract_id: '',
    buy_price: 0,
    payout: 0,
    balance_after: 0,
    error: message,
});

/** Default Filter-OFF sample (percentages 9.0/9.0/10.0/10.7/10.7/10.6/
 * 10.0×4): every Series-A stage gate passes — §8.3.2 then prefers the
 * enhanced Over 2 at Stage 1. */
const DEFAULT_SS_SEED = [
    ...Array(90).fill(0),
    ...Array(90).fill(1),
    ...Array(100).fill(2),
    ...Array(107).fill(3),
    ...Array(107).fill(4),
    ...Array(106).fill(5),
    ...Array(100).fill(6),
    ...Array(100).fill(7),
    ...Array(100).fill(8),
    ...Array(100).fill(9),
];

/** A 1000-digit window where every digit in `rare` occupies exactly
 * `rareEach` slots and digit 5 fills the rest. */
const seedFor = (rare: number[], rareEach: number): number[] => {
    const seed = Array.from({ length: 1000 - rare.length * rareEach }, () => 5);
    for (const digit of rare) for (let index = 0; index < rareEach; index += 1) seed.push(digit);
    return seed;
};

/** Everything qualifies (0,1,6,7,8,9 at 5% — every required-digit set
 * passes the inclusive 9.8% gate). */
const UNIVERSAL_SEED = seedFor([0, 1, 6, 7, 8, 9], 50);

describe('Signal Seeker Auto — dual series', () => {
    let harness: {
        controller: SignalSeekerController;
        deps: SignalSeekerEngineDeps;
        callbacks: jest.Mocked<SignalSeekerCallbacks>;
        config: ContractTypeConfig;
        session: SessionState;
        markets: { symbol: string; displayName: string }[];
        unavailable: string[];
        running: boolean;
        settlements: SettlementEntry[];
        purchaseResults: Array<Record<string, unknown>>;
        lastSnapshot: SignalSeekerControllerSnapshot | null;
        purchases: Array<SignalSeekerPurchaseParams>;
        seedBySymbol: Record<string, number[]>;
        flush: () => Promise<void>;
        settleLast: (profit: number) => Promise<void>;
        confirmTick: (digit?: number) => void;
        waitMs: (ms: number) => Promise<void>;
        waitForPurchases: (count: number, capMs?: number) => Promise<void>;
    };

    const buildHarness = (configOverrides: Partial<ContractTypeConfig> = {}, markets = ['A', 'B', 'C', 'D', 'E']) => {
        const config = makeConfig(configOverrides);
        const session = makeSession(config);
        const settlements: SettlementEntry[] = [];
        const purchaseResults: Array<DigitContractPurchaseResult> = [];
        const purchases: Array<SignalSeekerPurchaseParams> = [];
        const seedBySymbol: Record<string, number[]> = {};

        const callbacks = {
            setPurchaseInFlight: jest.fn(),
            markOpenContract: jest.fn(),
            setActiveContract: jest.fn(),
            publishLiveContract: jest.fn(),
            publishSettledContract: jest.fn(),
            journalPurchase: jest.fn(),
            journalResult: jest.fn(),
            playSettlementSound: jest.fn(),
            reportError: jest.fn(),
            notify: jest.fn(),
            requestStop: jest.fn(),
            onSnapshot: jest.fn(),
        } as unknown as jest.Mocked<SignalSeekerCallbacks>;

        const deps: SignalSeekerEngineDeps = {
            generation: 1,
            signal: new AbortController().signal,
            isRunActive: () => harness.running,
            getConfig: () => harness.config,
            getSession: () => harness.session,
            commitSession: next => {
                harness.session = next;
            },
            getBalance: () => 1000,
            getCurrency: () => 'USD',
            getTickWindow: () => 1000,
            getEligibleMarkets: () => harness.markets,
            getMarketContractTypes: jest.fn(async (symbol: string) =>
                harness.unavailable.includes(symbol) ? [] : ['DIGITOVER', 'DIGITUNDER', 'DIGITEVEN', 'DIGITODD']
            ),
            openTickStream: jest.fn(
                (_symbol: string, _onTick: (info: { digit: number | null; active: boolean }) => void) => {
                    (
                        harness as unknown as {
                            lastTickHandler?: (info: { digit: number | null; active: boolean }) => void;
                        }
                    ).lastTickHandler = _onTick;
                    return jest.fn();
                }
            ),
            fetchRecentDigits: jest.fn(async (symbol: string) => [...(seedBySymbol[symbol] ?? DEFAULT_SS_SEED)]),
            calculateStake: calculateNextStake,
            processResult: processTradeResult,
            evaluateStops: evaluateSessionRiskStops,
            isPurchaseBlocked,
            purchase: jest.fn(async (params: SignalSeekerPurchaseParams) => {
                purchases.push(params);
                const next = purchaseResults.shift();
                if (next) return next;
                return acceptedResult(params.stake, `C${purchases.length}`);
            }),
            waitForRetry: jest.fn(async () => true),
            shouldRetryPurchase: shouldRetryPurchaseAttempt,
            computeExpiry: () => null,
            subscribeSettlement: jest.fn((contractId: string, onSettled: SettlementEntry['onSettled']) => {
                settlements.push({ contractId, onSettled });
                return {
                    unsubscribe: () => {
                        const index = settlements.findIndex(entry => entry.contractId === contractId);
                        if (index >= 0) settlements.splice(index, 1);
                    },
                };
            }),
        };

        const callbacksRef = callbacks;
        const controller = createSignalSeekerController(deps, {
            ...callbacksRef,
            onSnapshot: snapshot => {
                callbacksRef.onSnapshot(snapshot);
                (harness as unknown as { lastSnapshot: SignalSeekerControllerSnapshot | null }).lastSnapshot = snapshot;
            },
        });

        const flush = async () => {
            for (let index = 0; index < 60; index += 1) await Promise.resolve();
        };

        const harnessLocal = {
            controller,
            deps,
            callbacks,
            get config() {
                return config;
            },
            set config(next: ContractTypeConfig) {
                Object.assign(config, next);
            },
            get session() {
                return session;
            },
            set session(next: SessionState) {
                Object.assign(session, next);
            },
            markets: markets.map(symbol => ({ symbol, displayName: `Market ${symbol}` })),
            unavailable: [] as string[],
            running: true,
            settlements,
            purchaseResults,
            lastSnapshot: null as SignalSeekerControllerSnapshot | null,
            purchases,
            seedBySymbol,
            flush,
            waitMs: async (ms: number) => {
                await new Promise(resolve => setTimeout(resolve, ms));
            },
            waitForPurchases: async (count: number, capMs = 10000) => {
                const deadline = Date.now() + capMs;
                while (Date.now() < deadline && purchases.length < count) {
                    await new Promise(resolve => setTimeout(resolve, 50));
                }
            },
            settleLast: async (profit: number) => {
                const entry = settlements[settlements.length - 1];
                expect(entry).toBeTruthy();
                entry.onSettled(profit, { contract_id: entry.contractId, profit, is_sold: 1, status: 'sold' });
                await flush();
            },
            confirmTick: (digit = 5) => {
                const handler = (
                    harnessLocal as unknown as {
                        lastTickHandler?: (info: { digit: number | null; active: boolean }) => void;
                    }
                ).lastTickHandler;
                handler?.({ digit, active: true });
            },
        };
        harness = harnessLocal as never;
        return harnessLocal;
    };

    beforeEach(() => {
        jest.useFakeTimers();
        // Deterministic fresh-cycle series selection: 0 → Series A,
        // 0.99 → Series B (§8.1 randomness is asserted explicitly).
        jest.spyOn(Math, 'random').mockReturnValue(0);
    });

    afterEach(() => {
        // A failing assertion must never leak a RUNNING controller into
        // the next test (its loop would steal the shared tick-handler
        // slot and starve the next harness of ticks).
        try {
            harness?.controller.destroy();
        } catch {
            /* already destroyed */
        }
        jest.useRealTimers();
        jest.restoreAllMocks();
        localStorage.clear();
    });

    it('AUTO-01 (§8.3/§14.11): filter OFF — DETERMINISTIC selection: lowest standard average wins, ties cycle after the last market, no randomness', async () => {
        jest.useRealTimers();
        const local = buildHarness({}, ['A', 'B']);
        // p0=p1=5 (Over 1 avg 5.0), p2=20 (enhanced avg 10 + cap breach),
        // p8=p9=9 (Under 8 avg 9.0), p7=10.4 (Under 7 cap breach).
        const profileQ = [
            ...Array(50).fill(0),
            ...Array(50).fill(1),
            ...Array(200).fill(2),
            ...Array(104).fill(3),
            ...Array(104).fill(4),
            ...Array(104).fill(5),
            ...Array(104).fill(6),
            ...Array(104).fill(7),
            ...Array(90).fill(8),
            ...Array(90).fill(9),
        ];
        local.seedBySymbol.A = profileQ;
        local.seedBySymbol.B = profileQ;
        local.controller.start();
        await local.flush();
        // No enhanced candidate qualifies anywhere → STANDARD tier → the
        // lowest average (5.0 on A) wins: Series A Over 1 on market A.
        await local.waitForPurchases(1);
        expect(local.purchases[0]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER', barrier: 1 });
        expect(local.lastSnapshot?.series).toBe('A');

        // S1 WIN → fresh scan excluding A: B's standard candidates tie at
        // 9.0 → cyclic order after A picks B, Series A before B.
        await local.settleLast(0.5);
        await local.waitForPurchases(2);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 1 });
        expect(local.lastSnapshot?.series).toBe('A');

        // S1 WIN again → only A is scannable → its 5.0 average wins again
        // (revisiting A is legal: B intervened — §9.2).
        await local.settleLast(0.5);
        await local.waitForPurchases(3);
        expect(local.purchases[2]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER', barrier: 1 });
        local.controller.stop();
    }, 30000);

    it('AUTO-02 (§8.3.2/§14.13): filter OFF — the ENHANCED tier is preferred and a Stage 1 Under 7 LOSS goes to Series B Stage 2 Over 3, NEVER Stage 3', async () => {
        jest.useRealTimers();
        const local = buildHarness({}, ['A', 'B', 'C']);
        // p0=12, p1=5, p2=5, p3=5, p4-p6=15, p7=8, p8=p9=10:
        // A-enhanced Over 2 blocked by the 10% cap (digit 0 at 12);
        // B-enhanced Under 7 avg 9.333 <= 9.8 with all digits <= 10 — the
        // ONLY enhanced candidate → the ENHANCED tier wins (§8.3.2).
        const profileP = [
            ...Array(120).fill(0),
            ...Array(50).fill(1),
            ...Array(50).fill(2),
            ...Array(50).fill(3),
            ...Array(150).fill(4),
            ...Array(150).fill(5),
            ...Array(150).fill(6),
            ...Array(80).fill(7),
            ...Array(100).fill(8),
            ...Array(100).fill(9),
        ];
        local.seedBySymbol.A = profileP;
        local.seedBySymbol.B = profileP;
        local.seedBySymbol.C = profileP;
        local.controller.start();
        await local.flush();
        await local.waitForPurchases(1);
        expect(local.purchases[0]).toMatchObject({ symbol: 'A', contractType: 'DIGITUNDER', barrier: 7 });
        expect(local.lastSnapshot?.series).toBe('B');

        // S1 WIN → fresh scan excluding A → B (cyclic) → Under 7 again.
        await local.settleLast(0.5);
        await local.waitForPurchases(2);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITUNDER', barrier: 7 });

        // S1 LOSS → the series STAYS B and Stage 2 = Over 3 fast-scans
        // the OTHER markets (never the preceding purchase B): A and C
        // both average 6.75 <= 10, cyclic-first after B → C Over 3.
        await local.settleLast(-0.5);
        await local.waitForPurchases(3);
        expect(local.purchases[2]).toMatchObject({ symbol: 'C', contractType: 'DIGITOVER', barrier: 3 });
        expect(local.lastSnapshot?.series).toBe('B');
        expect(local.lastSnapshot?.phase).toBe('FIRST_UNDER_6'); // stage 2 identity

        // S2 WIN → fresh Stage 1 again (enhanced tier, scan excludes C → A).
        await local.settleLast(0.5);
        await local.waitForPurchases(4);
        expect(local.purchases[3]).toMatchObject({ symbol: 'A', contractType: 'DIGITUNDER', barrier: 7 });
        local.controller.stop();
    }, 30000);

    it('AUTO-03 (§10/§14.17): filter ON fresh Stage 1 assesses BOTH series — the first qualifying signal locks its series', async () => {
        jest.useRealTimers();
        const local = buildHarness({ marketQualificationFilter: true }, ['A', 'B']);
        // A BLOCKS Over 1 (digit 0 at 20%) but qualifies everything else;
        // B qualifies universally. The first ready signal must be
        // B's Under 8 (8/9 → 1..7) — Series A never fires.
        local.seedBySymbol.A = [...Array(800).fill(5), ...Array(200).fill(0)];
        local.seedBySymbol.B = UNIVERSAL_SEED;
        local.controller.start();
        await local.flush();
        await local.waitMs(320);
        // Nothing before a pointer pair — percentages alone never buy stage 1.
        expect(local.purchases).toHaveLength(0);

        // A pair that WOULD be an Over-1 breakout (1→5) is irrelevant on A
        // (blocked); B's Under-8 template needs 8/9 → 1..7 on B's stream.
        local.confirmTick(9);
        await local.waitMs(300);
        local.confirmTick(4);
        await local.waitMs(320);
        expect(local.purchases).toHaveLength(1);
        expect(local.purchases[0]).toMatchObject({ symbol: 'B', contractType: 'DIGITUNDER', barrier: 8 });
        expect(local.lastSnapshot?.series).toBe('B');

        // Locked: B Stage 1 LOSS → B Stage 2 = OVER 3 on the SAME market
        // (§9.1 opposite direction) — percentage-only, no pointer.
        await local.settleLast(-0.5);
        await local.waitMs(320);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 3 });
        local.controller.stop();
    });

    it('AUTO-04 (§14.14/§14.15): filter ON — same market serves the OPPOSITE direction only; same direction advances even when the barrier differs', async () => {
        jest.useRealTimers();
        // A window where EVERY digit sits at 9% except 7/8/9 at ~12% —
        // Over 1 (needs 0,1) and Over 6 (needs 0..6) both qualify on it.
        const balanced = [
            ...Array(90).fill(0),
            ...Array(90).fill(1),
            ...Array(90).fill(2),
            ...Array(90).fill(3),
            ...Array(90).fill(4),
            ...Array(90).fill(5),
            ...Array(90).fill(6),
            ...Array(123).fill(7),
            ...Array(123).fill(8),
            ...Array(124).fill(9),
        ];
        // Series A with stage 2 customized to OVER 6 — the same direction
        // as stage 1's Over 1, so the SAME market is prohibited (§9.1).
        const local = buildHarness(
            {
                marketQualificationFilter: true,
                predictionSides: { ...DEFAULT_CONFIG.predictionSides, stage_2_first_under: 'over' },
                predictionBarriers: { ...DEFAULT_CONFIG.predictionBarriers, stage_2_first_under: 6 },
            },
            ['A', 'B']
        );
        local.seedBySymbol.A = balanced;
        local.seedBySymbol.B = balanced;
        local.controller.start();
        await local.flush();
        await local.waitMs(320);
        local.confirmTick(1);
        await local.waitMs(300);
        local.confirmTick(5);
        await local.waitMs(320);
        expect(local.purchases[0]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER', barrier: 1 });

        // S1 LOSS → stage 2 (Over 6): SAME market + SAME direction as the
        // last purchase is rejected EVEN THOUGH the barrier differs — the
        // rotation advances to B and executes there (percentage-only).
        await local.settleLast(-0.5);
        await local.waitMs(320);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 6 });
        local.controller.stop();
    });

    it("AUTO-05 (§6.1): pointer consumption is per market and per EVENT — each market's own fresh pair fires; no cross-market un-consuming", async () => {
        jest.useRealTimers();
        const local = buildHarness({ marketQualificationFilter: true }, ['A', 'B']);
        local.seedBySymbol.A = UNIVERSAL_SEED;
        local.seedBySymbol.B = UNIVERSAL_SEED;
        local.controller.start();
        await local.flush();
        await local.waitMs(320);
        local.confirmTick(1);
        await local.waitMs(300);
        local.confirmTick(5);
        await local.waitMs(320);
        expect(local.purchases).toHaveLength(1);
        expect(local.purchases[0]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER', barrier: 1 });

        // S1 WIN → advance to B. B's OWN pair (its own tick events) fires —
        // A's consumed pair never blocks B (per-market consumption).
        await local.settleLast(0.5);
        await local.waitMs(320);
        local.confirmTick(1);
        await local.waitMs(300);
        local.confirmTick(5);
        await local.waitMs(320);
        expect(local.purchases).toHaveLength(2);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 1 });

        // B WIN → the rotation wraps back to A. The re-emitted 1→5 is a
        // pair of NEW tick events (the window reseeded in between) — a
        // genuinely fresh pair — so it re-arms and fires (§6.1: an
        // unconsumed NEW valid pair is required, and this is one).
        await local.settleLast(0.5);
        await local.waitMs(320);
        local.confirmTick(1);
        await local.waitMs(300);
        local.confirmTick(5);
        await local.waitMs(320);
        expect(local.purchases).toHaveLength(3);
        expect(local.purchases[2]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER', barrier: 1 });

        // And B re-arms again after A's WIN advances back to it.
        await local.settleLast(0.5);
        await local.waitMs(320);
        local.confirmTick(1);
        await local.waitMs(300);
        local.confirmTick(5);
        await local.waitMs(320);
        expect(local.purchases).toHaveLength(4);
        expect(local.purchases[3]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 1 });
        local.controller.stop();
    });

    it('AUTO-06 (§6.2/§14.24): an unsatisfiable signal-stage breakout (Over 8) is surfaced as blocked — never purchased, never converted', async () => {
        jest.useRealTimers();
        const local = buildHarness(
            {
                marketQualificationFilter: true,
                predictionBarriers: { ...DEFAULT_CONFIG.predictionBarriers, stage_1_initial_over: 8 },
            },
            ['A', 'B']
        );
        local.seedBySymbol.A = UNIVERSAL_SEED;
        local.controller.start();
        await local.flush();
        await local.waitMs(320);
        // Any pair — even a perfect breakout shape — never buys Over 8.
        local.confirmTick(1);
        await local.waitMs(300);
        local.confirmTick(5);
        await local.waitMs(320);
        expect(local.purchases).toHaveLength(0);
        expect(local.lastSnapshot?.qualification).toMatchObject({ state: 'blocked' });
        expect(local.lastSnapshot?.qualification?.reason).toMatch(/No valid breakout destination/);
        local.controller.stop();
    });

    it('AUTO-PERSIST (§12/§14.4): saved Series A values survive; absent Series B initializes from its defaults; saved filter choices win', () => {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                signal_seeker: {
                    predictionSides: { stage_1_initial_over: 'under', stage_2_first_under: 'over' },
                    predictionBarriers: { stage_1_initial_over: 4, stage_2_first_under: 5 },
                    marketQualificationFilter: true,
                },
            })
        );
        const loaded = loadAllConfigs().signal_seeker;
        // Series A = the EXISTING predictionBarriers/predictionSides blob —
        // the user's customized values migrated untouched.
        expect(loaded.predictionSides.stage_1_initial_over).toBe('under');
        expect(loaded.predictionSides.stage_2_first_under).toBe('over');
        expect(loaded.predictionSides.stage_3_recovery_over).toBe('over'); // untouched default
        expect(loaded.predictionBarriers.stage_1_initial_over).toBe(4);
        expect(loaded.predictionBarriers.stage_2_first_under).toBe(5);
        // Series B had NO saved values → the §2.1 defaults initialize it —
        // never copied from Series A.
        expect(loaded.predictionSidesB).toEqual(SIGNAL_SEEKER_SERIES_B_SIDES);
        expect(loaded.predictionBarriersB).toEqual(SIGNAL_SEEKER_SERIES_B_BARRIERS);
        // A previously SAVED filter choice always beats the new OFF default.
        expect(loaded.marketQualificationFilter).toBe(true);
        // §2.2/§8/§12 — the NEW v2 slots initialize from their defaults
        // where nothing is saved: enhanced Over 2 / Under 7, 9.8 Filter-ON
        // thresholds, 10.0/9.8/10.0 Filter-OFF tiers.
        expect(loaded.predictionSideEnhancedA).toBe('over');
        expect(loaded.predictionBarrierEnhancedA).toBe(2);
        expect(loaded.predictionSideEnhancedB).toBe('under');
        expect(loaded.predictionBarrierEnhancedB).toBe(7);
        expect(loaded.filterOnThresholdA1).toBe(9.8);
        expect(loaded.filterOffStandardAvgB).toBe(10.0);
        expect(loaded.filterOffEnhancedAvgB).toBe(9.8);
        expect(loaded.filterOffEnhancedCapB).toBe(10.0);
    });

    it('AUTO-PERSIST (§4): no saved filter choice → OFF; a saved OFF stays OFF; corrupt Series B values fall back to B defaults', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ signal_seeker: {} }));
        expect(loadAllConfigs().signal_seeker.marketQualificationFilter).toBe(false);

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                signal_seeker: { marketQualificationFilter: false, predictionBarriersB: { stage_1_initial_over: 99 } },
            })
        );
        const loaded = loadAllConfigs().signal_seeker;
        expect(loaded.marketQualificationFilter).toBe(false);
        expect(loaded.predictionBarriersB.stage_1_initial_over).toBe(8); // B default, side-valid only

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                signal_seeker: {
                    predictionSidesB: { stage_2_first_under: 'under' },
                    predictionBarriersB: { stage_2_first_under: 42 },
                },
            })
        );
        // The corrupt 42 is out of Under's 1–9 range → falls back to the
        // stage's Series B default (3); the side sanitizes to 'under'.
        const repaired = loadAllConfigs().signal_seeker;
        expect(repaired.predictionSidesB.stage_2_first_under).toBe('under');
        expect(repaired.predictionBarriersB.stage_2_first_under).toBe(3);

        // §14.26 — v2 slots: saved decimals preserved; corrupt values fall
        // back to their own defaults, never to another mode's values.
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                signal_seeker: {
                    predictionBarrierEnhancedA: 4,
                    predictionSideEnhancedB: 'over',
                    filterOnThresholdB1: 11.25,
                    filterOffEnhancedCapA: 10.5,
                    filterOffStandardAvgB: 'garbage',
                },
            })
        );
        const v2 = loadAllConfigs().signal_seeker;
        expect(v2.predictionBarrierEnhancedA).toBe(4);
        expect(v2.predictionSideEnhancedB).toBe('over');
        expect(v2.filterOnThresholdB1).toBe(11.25);
        expect(v2.filterOffEnhancedCapA).toBe(10.5);
        expect(v2.filterOffStandardAvgB).toBe(10.0); // corrupt → default
        expect(v2.filterOffEnhancedAvgB).toBe(9.8); // untouched default
    });

    it('AUTO-ERR (§11): a transient purchase failure keeps the run alive — bounded pause, then the SAME step retries', async () => {
        (Math.random as jest.Mock).mockReturnValue(0);
        const local = buildHarness({}, ['A', 'B']);
        local.purchaseResults.push(
            errorResult('No proposal response'),
            errorResult('No proposal response'),
            errorResult('No proposal response'),
            errorResult('No proposal response'),
            errorResult('No proposal response') // the whole 5-attempt burst fails
        );
        local.controller.start();
        await local.flush();
        // The 5-attempt burst failed → explicit paused state, run alive.
        expect(local.purchases).toHaveLength(5);
        expect(local.lastSnapshot?.pausedReason).toMatch(/purchase error/);
        expect(local.lastSnapshot?.running).toBe(true);
        await jest.advanceTimersByTimeAsync(5000);
        await local.flush();
        expect(local.purchases).toHaveLength(6); // retried and accepted
        expect(local.lastSnapshot?.pausedReason).toBeNull();
        local.controller.stop();
    });

    // ═══ Zombie-socket scan reads (execution-reliability spec §5/§7/§8) ═══
    // The settlement transport already documents the failure mode: a
    // half-open socket keeps readyState OPEN while every read waits
    // forever. The Stage 2 scan's data reads (ticks_history,
    // contracts_for) ride the SAME socket — a hung read after a
    // confirmed Stage 1 loss must never park the loop silently while
    // the run still shows RUNNING (the reported Stage 2 deadlock).
    it('AUTO-HANG-01 (§7/§8): a hung tick-history read after a Stage 1 loss cannot park the Stage 2 scan — bounded reads, surfaced wait, revival, automatic recovery', async () => {
        jest.useRealTimers();
        (Math.random as jest.Mock).mockReturnValue(0);
        const local = buildHarness({}, ['A', 'B']);
        local.deps.scanReadTimeoutMs = 150;
        const revive = jest.fn();
        local.deps.reviveConnection = revive;
        local.controller.start();
        await local.flush();
        await local.waitForPurchases(1);
        expect(local.purchases[0]).toMatchObject({ symbol: 'A' });
        // Let the ≤1 s scan cache go stale — in production the contract
        // settles seconds after the buy, so the first Stage 2 pass must
        // actually REFETCH (this is the hung read; a fresh cache would
        // pre-empt it).
        await local.waitMs(1200);

        // Stage 1 LOSS confirmed → Stage 2 activates. The socket is now a
        // zombie: every ticks_history read hangs forever.
        let historyHung = true;
        (local.deps.fetchRecentDigits as jest.Mock).mockImplementation(async () => {
            if (historyHung) return new Promise<number[]>(() => undefined);
            return [...DEFAULT_SS_SEED];
        });
        await local.settleLast(-0.5);

        // The stall is surfaced honestly (never silent), the connection
        // revival fires after the bounded failures, and once the socket
        // answers again the Stage 2 recovery purchase happens WITHOUT
        // any user action (continuous execution, §8).
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline && revive.mock.calls.length === 0) {
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        expect(revive).toHaveBeenCalled();
        expect(local.callbacks.notify).toHaveBeenCalledWith(
            expect.stringMatching(/timed out|reviving/i),
            expect.any(String)
        );
        expect(local.lastSnapshot?.running).toBe(true);
        expect(local.purchases).toHaveLength(1); // nothing unqualified was bought while waiting

        historyHung = false; // the revived connection answers again
        await local.waitForPurchases(2, 8000);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITUNDER', barrier: 6 });
        expect(local.lastSnapshot?.phase).toBe('FIRST_UNDER_6');

        // The full cycle continues: Stage 2 WIN → fresh Stage 1 purchase.
        await local.settleLast(0.5);
        await local.waitForPurchases(3, 8000);
        expect(local.purchases[2]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER' });
        local.controller.stop();
    }, 25000);

    it('AUTO-HANG-02 (§5.1/§7): a hung contracts_for read on one market is skipped — the other selected markets keep trading', async () => {
        jest.useRealTimers();
        (Math.random as jest.Mock).mockReturnValue(0);
        const local = buildHarness({}, ['A', 'B']);
        local.deps.scanReadTimeoutMs = 150;
        local.controller.start();
        await local.flush();
        await local.waitForPurchases(1);
        expect(local.purchases[0]).toMatchObject({ symbol: 'A' });

        // A NEW market becomes eligible mid-run (uncached — its
        // contracts_for read has never run) and its read hangs forever.
        local.markets.push({ symbol: 'C', displayName: 'Market C' });
        (local.deps.getMarketContractTypes as jest.Mock).mockImplementation(async (symbol: string) => {
            if (symbol === 'C') return new Promise<string[]>(() => undefined);
            return ['DIGITOVER', 'DIGITUNDER', 'DIGITEVEN', 'DIGITODD'];
        });
        await local.settleLast(-0.5);

        // Stage 2 must trade the OTHER qualifying market (B) — the hung
        // availability read on C is bounded and skipped, never a silent
        // park of the whole loop.
        await local.waitForPurchases(2, 8000);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITUNDER', barrier: 6 });
        expect(local.lastSnapshot?.running).toBe(true);
        local.controller.stop();
    }, 25000);
});
