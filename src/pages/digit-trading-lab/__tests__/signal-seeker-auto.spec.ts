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
            fetchRecentDigits: jest.fn(async (symbol: string) => [...(seedBySymbol[symbol] ?? [])]),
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
            for (let index = 0; index < 10; index += 1) await Promise.resolve();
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

    it('AUTO-01 (§8.1/§14.6): filter OFF — the fresh cycle RANDOMLY picks a series, repeats allowed, Series B runs its own contracts', async () => {
        jest.useRealTimers();
        (Math.random as jest.Mock).mockReturnValue(0.99); // Series B
        const local = buildHarness({}, ['A', 'B']);
        local.controller.start();
        await local.flush();
        // Series B Stage 1 default = UNDER 8.
        expect(local.purchases[0]).toMatchObject({ symbol: 'A', contractType: 'DIGITUNDER', barrier: 8 });
        expect(local.lastSnapshot?.series).toBe('B');

        // S1 WIN → fresh cycle: random picks B AGAIN (0.99) — the same
        // series may legitimately repeat — and B's Stage 1 re-arms.
        await local.settleLast(0.5);
        await local.waitMs(60);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITUNDER', barrier: 8 });
        expect(local.lastSnapshot?.series).toBe('B');
        local.controller.stop();
    });

    it("AUTO-02 (§14.5): the series is LOCKED for the whole recovery cycle — a Series B loss recovers with B's contracts only", async () => {
        jest.useRealTimers();
        (Math.random as jest.Mock).mockReturnValue(0.99); // Series B
        const local = buildHarness({}, ['A', 'B', 'C']);
        local.controller.start();
        await local.flush();

        // B Stage 1 (Under 8) LOSS → B Stage 2 = OVER 3 (never A's Under 6).
        await local.settleLast(-0.5);
        await local.waitMs(60);
        expect(local.purchases[1]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 3 });
        expect(local.lastSnapshot?.series).toBe('B');

        // B Stage 2 LOSS → B Stage 3 = UNDER 7 (next market, §9.2).
        await local.settleLast(-0.5);
        await local.waitMs(60);
        expect(local.purchases[2]).toMatchObject({ symbol: 'C', contractType: 'DIGITUNDER', barrier: 7 });

        // B Stage 3 LOSS → B Stage 4 = OVER 3 (different market, §9.2).
        await local.settleLast(-0.5);
        await local.waitMs(60);
        expect(local.purchases[3]).toMatchObject({ symbol: 'A', contractType: 'DIGITOVER', barrier: 3 });

        // B Stage 4 settles → a NEW cycle picks Series A (random 0).
        (Math.random as jest.Mock).mockReturnValue(0);
        await local.settleLast(0.5);
        await local.waitMs(60);
        expect(local.purchases[4]).toMatchObject({ symbol: 'B', contractType: 'DIGITOVER', barrier: 1 });
        expect(local.lastSnapshot?.series).toBe('A');
        local.controller.stop();
    });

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
});
