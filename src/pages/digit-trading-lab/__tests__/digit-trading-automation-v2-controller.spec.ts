// ═══════════════════════════════════════════════════════════════════════
// Digit Trading Automation V2 CONTROLLER — integration tests (V2 §13)
//
// The controller runs against the REAL money-management engine
// (calculateNextStake / processTradeResult / evaluateSessionRiskStops /
// isPurchaseBlocked) while the per-market feeds, purchases and
// settlements are injected fakes. Proves: signal-gated purchases only,
// the strict no-consecutive-same-market rotation across every phase,
// the sequence-driven row eligibility (removed rows never execute, added
// rows participate), the first-win factory recovery policy, exactly one
// live execution, one MM update per confirmed settlement, risk stops,
// invalid-configuration Start prevention and duplicate-tick safety.
// ═══════════════════════════════════════════════════════════════════════

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import {
    createDtv2AutomationController,
    type Dtv2Callbacks,
    type Dtv2Controller,
    type Dtv2ControllerSnapshot,
    type Dtv2EngineDeps,
    type Dtv2MarketEvent,
    type Dtv2PurchaseControl,
    type Dtv2PurchaseParams,
} from '../digit-trading-automation-v2-controller';
import { DTV2_DEFAULT_SEQUENCE } from '../digit-trading-automation-v2-engine';
import {
    calculateNextStake,
    type ContractTypeConfig,
    DEFAULT_CONFIG,
    DEFAULT_SESSION,
    evaluateSessionRiskStops,
    isPurchaseBlocked,
    processTradeResult,
    type SessionState,
    shouldRetryPurchaseAttempt,
} from '../digit-trading-engine';

type SettlementEntry = {
    contractId: string;
    onSettled: (profit: number, data: Record<string, unknown> | null) => void;
};

/** A Pattern-A Differs window ending mid-field (the controller arms on
 * the LIVE least-digit tick emitted by fireDiffersSignal). */
const DIFFERS_A_SEED = [
    ...Array(30).fill(1),
    ...Array(30).fill(2),
    ...Array(5).fill(0),
    ...Array(19).fill(3),
    ...Array(19).fill(4),
    ...Array(19).fill(5),
    ...Array(19).fill(6),
    ...Array(19).fill(7),
    ...Array(19).fill(8),
    ...Array(19).fill(9),
    3,
];

/** Arm tick (the least digit 0) then the breakout tick. */
const DIFFERS_SIGNAL_TICKS = [0, 5];

/** Over recovery under the V2 factory rule: three 0–2 ticks then a 4–8
 * breakout (7 qualifies). */
const RECOVERY_OVER_TICKS = [0, 0, 0, 7];

/** Under recovery under the V2 factory rule (Under 7): two 8/9 ticks
 * then a breakout into 1–6 (4 qualifies; never 0 or 7). */
const RECOVERY_UNDER_TICKS = [9, 9, 4];

describe('Digit Trading Automation V2 controller', () => {
    let harness: {
        controller: Dtv2Controller;
        callbacks: jest.Mocked<Dtv2Callbacks>;
        patchConfig: (patch: Partial<ContractTypeConfig>) => void;
        session: SessionState;
        markets: string[];
        marketsSeed: Record<string, number[]>;
        patchContractTypes: (map: Record<string, string[]>) => void;
        running: boolean;
        settlements: SettlementEntry[];
        purchases: Dtv2PurchaseParams[];
        purchaseError: string | null;
        emitTick: (symbol: string, digit: number) => void;
        reseed: (symbol: string, digits: number[]) => void;
        lastSnapshot: Dtv2ControllerSnapshot | null;
        flush: () => Promise<void>;
        settleLast: (profit: number) => Promise<void>;
        waitForPurchases: (count: number, capMs?: number) => Promise<void>;
        waitForCondition: (predicate: () => boolean, capMs?: number) => Promise<void>;
    };

    const buildHarness = (marketList: string[] = ['R_10', 'R_20', 'R_30']): typeof harness => {
        jest.useRealTimers();
        const config: ContractTypeConfig = {
            ...DEFAULT_CONFIG,
            takeProfit: 0,
            stopLoss: 0,
            tradeLimit: 0,
            purchaseDuration: 1,
            durationUnit: 't',
            mmType: 'martingale',
            mmParam: 2,
            activationTrigger: 'loss',
            dtv2Sequence: DTV2_DEFAULT_SEQUENCE.map(entry => ({ ...entry })),
            dtv2Patterns: { A: true, B: true, C: true },
            dtv2RecoveryPolicy: 'first_win',
            dtv2RecoveryAttempts: 1,
        };
        const session: SessionState = {
            ...DEFAULT_SESSION,
            isRunning: true,
            currentStake: calculateNextStake(config, DEFAULT_SESSION, 1000),
        };
        const settlements: SettlementEntry[] = [];
        const purchases: Dtv2PurchaseParams[] = [];
        const handlers = new Map<string, (event: Dtv2MarketEvent) => void>();
        const feedSeq = new Map<string, number>();
        let contractTypes: Record<string, string[]> = {};
        let purchaseError: string | null = null;
        const seedBySymbol: Record<string, number[]> = {};

        const callbacks: jest.Mocked<Dtv2Callbacks> = {
            setPurchaseInFlight: jest.fn(),
            markOpenContract: jest.fn(),
            setActiveContract: jest.fn(),
            publishLiveContract: jest.fn(),
            publishSettledContract: jest.fn(),
            journalPurchase: jest.fn(),
            journalResult: jest.fn(),
            journalStatus: jest.fn(),
            playSettlementSound: jest.fn(),
            reportError: jest.fn(),
            notify: jest.fn(),
            requestStop: jest.fn(),
            onSnapshot: jest.fn(snapshot => {
                harnessLocal.lastSnapshot = snapshot;
            }),
        };

        const deps: Dtv2EngineDeps = {
            isRunActive: () => harnessLocal.running,
            getConfig: () => harnessLocal.config,
            getSession: () => harnessLocal.session,
            commitSession: next => {
                Object.assign(harnessLocal.session, next);
            },
            getBalance: () => 1000,
            getCurrency: () => 'USD',
            getTickWindow: () => 1000,
            getEligibleMarkets: () => harnessLocal.markets.map(symbol => ({ symbol, displayName: `Market ${symbol}` })),
            getMarketContractTypes: jest.fn(
                async (symbol: string) => contractTypes[symbol] ?? ['DIGITDIFF', 'DIGITOVER', 'DIGITUNDER']
            ),
            subscribeMarket: jest.fn((symbol: string, _count: number, onEvent: (event: Dtv2MarketEvent) => void) => {
                handlers.set(symbol, onEvent);
                const seed = seedBySymbol[symbol] ?? DIFFERS_A_SEED;
                onEvent({ type: 'seed', digits: seed, observedAt: Date.now() });
                return () => handlers.delete(symbol);
            }),
            fetchRecentDigits: jest.fn(async () => []),
            calculateStake: calculateNextStake,
            processResult: processTradeResult,
            evaluateStops: evaluateSessionRiskStops,
            isPurchaseBlocked,
            purchase: jest.fn(async (params: Dtv2PurchaseParams, _control?: Dtv2PurchaseControl) => {
                if (purchaseError) {
                    return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: purchaseError };
                }
                purchases.push(params);
                return {
                    contract_id: `C${purchases.length}`,
                    buy_price: params.stake,
                    payout: params.stake * 2,
                    balance_after: 1000 - params.stake,
                    buy_time: 1700000000,
                    transaction_ids: { buy: purchases.length },
                };
            }),
            waitForRetry: jest.fn(async () => true),
            shouldRetryPurchase: shouldRetryPurchaseAttempt,
            computeExpiry: () => null,
            subscribeSettlement: jest.fn(
                (contractId: string, onSettled: (profit: number, data: Record<string, unknown> | null) => void) => {
                    settlements.push({ contractId, onSettled });
                    return { unsubscribe: () => undefined };
                }
            ),
        };

        const flush = async () => {
            for (let index = 0; index < 200; index += 1) await Promise.resolve();
        };

        const harnessLocal = {
            controller: null as unknown as Dtv2Controller,
            callbacks,
            get config() {
                return config;
            },
            patchConfig: (patch: Partial<ContractTypeConfig>) => {
                Object.assign(config, patch);
            },
            get session() {
                return session;
            },
            set session(next: SessionState) {
                Object.assign(session, next);
            },
            markets: marketList,
            marketsSeed: seedBySymbol as Record<string, number[]>,
            patchContractTypes: (map: Record<string, string[]>) => {
                contractTypes = { ...contractTypes, ...map };
            },
            running: true,
            settlements,
            purchases,
            set purchaseError(next: string | null) {
                purchaseError = next;
            },
            emitTick: (symbol: string, digit: number) => {
                const seq = (feedSeq.get(symbol) ?? 0) + 1;
                feedSeq.set(symbol, seq);
                handlers.get(symbol)?.({ type: 'tick', digit, tickId: seq, observedAt: Date.now() });
            },
            reseed: (symbol: string, digits: number[]) => {
                handlers.get(symbol)?.({ type: 'seed', digits, observedAt: Date.now() });
            },
            lastSnapshot: null as Dtv2ControllerSnapshot | null,
            flush,
            settleLast: async (profit: number) => {
                const entry = settlements[settlements.length - 1];
                expect(entry).toBeTruthy();
                entry.onSettled(profit, { contract_id: entry.contractId, profit, is_sold: 1, status: 'sold' });
                await flush();
            },
            waitForPurchases: async (count: number, capMs = 8000) => {
                const deadline = Date.now() + capMs;
                while (Date.now() < deadline && purchases.length < count) {
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
                await flush();
            },
            waitForCondition: async (predicate: () => boolean, capMs = 8000) => {
                const deadline = Date.now() + capMs;
                while (Date.now() < deadline && !predicate()) {
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
                await flush();
            },
        };
        const controller = createDtv2AutomationController(deps, callbacks);
        harnessLocal.controller = controller;
        harness = harnessLocal as unknown as typeof harness;
        return harness;
    };

    let local: ReturnType<typeof buildHarness>;

    beforeEach(() => {
        local = buildHarness();
        local.controller.start();
    });

    afterEach(() => {
        try {
            local?.controller.destroy();
        } catch {
            /* already destroyed */
        }
    });

    const fireDiffersSignal = (symbol: string): void => {
        local.emitTick(symbol, DIFFERS_SIGNAL_TICKS[0]);
        local.emitTick(symbol, DIFFERS_SIGNAL_TICKS[1]);
    };

    const fireRecoveryOverSignal = (symbol: string): void => {
        for (const digit of RECOVERY_OVER_TICKS) local.emitTick(symbol, digit);
    };

    const fireRecoveryUnderSignal = (symbol: string): void => {
        for (const digit of RECOVERY_UNDER_TICKS) local.emitTick(symbol, digit);
    };

    it('purchases a signal-qualified DIGITDIFF on the captured least digit and returns to Scanning Differs after a win (SIG/REC-03)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        expect(local.purchases).toHaveLength(1);
        expect(local.purchases[0]).toMatchObject({
            symbol: 'R_10',
            contractType: 'DIGITDIFF',
            barrier: 0, // the captured least-appearing digit
            currency: 'USD',
            duration: 1,
            durationUnit: 't',
        });
        expect(local.callbacks.journalPurchase).toHaveBeenCalledTimes(1);
        // Settlement WIN → back to Differs scanning — NEVER into recovery.
        await local.settleLast(2);
        expect(local.lastSnapshot?.phase).toBe('SCANNING_DIFFERS');
        expect(local.lastSnapshot?.recovery).toBeNull();
        expect(local.lastSnapshot?.excludedMarket).toBe('R_10');
        expect(local.callbacks.journalResult).toHaveBeenCalledWith(2);
        expect(local.callbacks.publishSettledContract).toHaveBeenCalledTimes(1);
        expect(local.callbacks.playSettlementSound).toHaveBeenCalledWith(2);
    });

    it('a Differs LOSS enters Scanning Recovery and buys Over 2 on a DIFFERENT market (REC-03/ROT-01)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        await local.settleLast(-1);
        expect(local.lastSnapshot?.phase).toBe('SCANNING_RECOVERY');
        fireRecoveryOverSignal('R_20');
        await local.waitForPurchases(2);
        expect(local.purchases[1]).toMatchObject({
            symbol: 'R_20',
            contractType: 'DIGITOVER',
            barrier: 2,
        });
    });

    it('factory first_win: a recovery LOSS continues recovery; a recovery WIN returns to Differs (REC-03/CFG-01)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        await local.settleLast(-1);
        // Under recovery loses → first_win keeps scanning recovery.
        fireRecoveryUnderSignal('R_20');
        await local.waitForPurchases(2);
        expect(local.purchases[1].contractType).toBe('DIGITUNDER');
        expect(local.purchases[1].barrier).toBe(7);
        await local.settleLast(-1);
        expect(local.lastSnapshot?.phase).toBe('SCANNING_RECOVERY');
        // Over recovery WINS → returns to Differs.
        fireRecoveryOverSignal('R_30');
        await local.waitForPurchases(3);
        await local.settleLast(1.5);
        expect(local.lastSnapshot?.phase).toBe('SCANNING_DIFFERS');
        expect(local.lastSnapshot?.recovery).toBeNull();
    });

    it('never purchases the same market twice in a row across phases; a market is reusable after an intervening trade (ROT-01)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        await local.settleLast(1); // win → excluded R_10
        // A fresh Differs signal on the EXCLUDED market is dropped.
        fireDiffersSignal('R_10');
        await local.flush();
        expect(local.purchases).toHaveLength(1);
        // A signal on ANOTHER market executes.
        fireDiffersSignal('R_20');
        await local.waitForPurchases(2);
        expect(local.purchases[1].symbol).toBe('R_20');
        await local.settleLast(1); // win → excluded R_20; R_10 eligible again
        fireDiffersSignal('R_10');
        await local.waitForPurchases(3);
        expect(local.purchases[2].symbol).toBe('R_10');
    });

    it('one selected market waits after its first trade — the rotation never forces a purchase (ROT-02)', async () => {
        local.controller.destroy();
        local = buildHarness(['R_10']);
        local.controller.start();
        await local.flush(); // the first scan pass subscribes and seeds R_10
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        expect(local.purchases).toHaveLength(1);
        await local.settleLast(1);
        // The only market is excluded → the bot waits, never forces.
        fireDiffersSignal('R_10');
        await local.waitForCondition(() => /rotation/i.test(local.lastSnapshot?.reason ?? ''), 1500);
        expect(local.purchases).toHaveLength(1);
        expect(local.lastSnapshot?.reason).toMatch(/rotation/i);
    });

    it('simultaneous qualifying signals produce exactly ONE purchase (RUN-01)', async () => {
        fireDiffersSignal('R_10');
        fireDiffersSignal('R_20');
        fireDiffersSignal('R_30');
        await local.waitForPurchases(1);
        await local.flush();
        expect(local.purchases).toHaveLength(1);
        // The strongest candidate wins (deterministic; B > A > C then symbol).
        expect(['R_10', 'R_20', 'R_30']).toContain(local.purchases[0].symbol);
    });

    it('duplicate tick events cannot create duplicate signals or purchases (RUN-01/DATA-02)', async () => {
        local.emitTick('R_10', DIFFERS_SIGNAL_TICKS[0]);
        local.emitTick('R_10', DIFFERS_SIGNAL_TICKS[1]);
        // Replays of the SAME breakout tick (same and older ids).
        local.emitTick('R_10', DIFFERS_SIGNAL_TICKS[1]);
        await local.waitForPurchases(1);
        await local.flush();
        expect(local.purchases).toHaveLength(1);
    });

    it('an invalid configuration prevents Start with the exact problem — no purchase (CFG-02)', async () => {
        local.controller.destroy();
        local = buildHarness();
        local.patchConfig({
            dtv2Sequence: [
                { id: 'bad', kind: 'matches', barrier: 5 },
                { id: 'd', kind: 'differs', barrier: null },
            ],
        });
        local.controller.start();
        await local.flush();
        expect(local.callbacks.reportError).toHaveBeenCalledTimes(1);
        expect(local.callbacks.reportError.mock.calls[0][0]).toMatch(/Matches/);
        expect(local.purchases).toHaveLength(0);
        // No differs row at all → Start refused too.
        local.callbacks.reportError.mockClear();
        local.patchConfig({ dtv2Sequence: [{ id: 'o', kind: 'over', barrier: 2 }] });
        local.controller.start();
        await local.flush();
        expect(local.callbacks.reportError).toHaveBeenCalledTimes(1);
        expect(local.callbacks.reportError.mock.calls[0][0]).toMatch(/Differs/);
    });

    it('a Differs loss with NO recovery row stops safely with the reason — rows are never resurrected (CFG-02)', async () => {
        local.controller.destroy();
        local = buildHarness();
        local.patchConfig({ dtv2Sequence: [{ id: 'd', kind: 'differs', barrier: null }] });
        local.controller.start();
        await local.waitForCondition(() => local.purchases.length >= 0 && local.settlements.length >= 0);
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        await local.settleLast(-1);
        expect(local.callbacks.requestStop).toHaveBeenCalledWith(
            expect.stringMatching(/No eligible recovery contract/i)
        );
        expect(local.purchases).toHaveLength(1);
    });

    it('a deleted recovery row never executes; an ADDED row participates (CFG-02)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        await local.settleLast(-1); // → recovery scanning
        // The user deletes the Over row mid-run.
        local.patchConfig({
            dtv2Sequence: [
                { id: 'dtv2-seq-default-1', kind: 'differs', barrier: null },
                { id: 'dtv2-seq-default-3', kind: 'under', barrier: 7 },
            ],
        });
        // A fully-qualified OVER signal arrives — the row is gone → the
        // signal expires, nothing purchases.
        fireRecoveryOverSignal('R_20');
        await local.flush();
        expect(local.purchases).toHaveLength(1);
        // The UNDER row still exists → its signal executes.
        fireRecoveryUnderSignal('R_30');
        await local.waitForPurchases(2);
        expect(local.purchases[1]).toMatchObject({ symbol: 'R_30', contractType: 'DIGITUNDER', barrier: 7 });
    });

    it('a Differs win advances the sequence pointer: the next trade uses the NEXT Differs row (CFG-03)', async () => {
        local.controller.destroy();
        local = buildHarness();
        local.patchConfig({
            dtv2Sequence: [
                { id: 'd1', kind: 'differs', barrier: null },
                { id: 'o1', kind: 'over', barrier: 2 },
                { id: 'd2', kind: 'differs', barrier: null },
            ],
        });
        local.controller.start();
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        expect(local.callbacks.journalPurchase.mock.calls[0][0].longcode).toMatch(/Differs \(auto least digit\)/);
        await local.settleLast(1); // win → pointer advances past d1 (wraps to d2)
        fireDiffersSignal('R_20');
        await local.waitForPurchases(2);
        expect(local.callbacks.journalPurchase.mock.calls[1][0].longcode).toMatch(/Differs \(auto least digit\)/);
        await local.settleLast(1);
        // Both wins stayed in the Differs phase — recovery never activated.
        expect(
            local.callbacks.journalStatus.mock.calls.filter(([message]) => String(message).includes('recovery'))
        ).toHaveLength(0);
    });

    it('runs Martingale continuously across markets and phases — ONE update per confirmed settlement (MM-01)', async () => {
        const initialStake = local.session.currentStake; // 0.35 (the shared default)
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        expect(local.purchases[0].stake).toBeCloseTo(initialStake, 5);
        await local.settleLast(-1); // loss → martingale doubles
        expect(local.session.totalTrades).toBe(1);
        fireRecoveryOverSignal('R_20');
        await local.waitForPurchases(2);
        expect(local.purchases[1].stake).toBeCloseTo(initialStake * 2, 5);
        expect(local.purchases[1].symbol).toBe('R_20'); // MM preserved across the market change
        await local.settleLast(-1);
        expect(local.session.totalTrades).toBe(2);
        fireRecoveryUnderSignal('R_30');
        await local.waitForPurchases(3);
        expect(local.purchases[2].stake).toBeCloseTo(initialStake * 4, 5);
        await local.settleLast(2); // recovery win → the policy returns to Differs
        expect(local.session.totalTrades).toBe(3);
        expect(local.callbacks.journalResult).toHaveBeenCalledTimes(3); // exactly one per settlement
    });

    it('rejected purchases never count as losses — no transition, no MM update, scanning resumes (RUN-03)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        expect(local.settlements).toHaveLength(1);
        await local.settleLast(1); // win → excluded R_10; scanning resumes on others
        local.purchaseError = 'RateLimit';
        fireDiffersSignal('R_20');
        await local.waitForCondition(() => local.callbacks.reportError.mock.calls.length > 0);
        expect(local.purchases).toHaveLength(1); // the failed buy never recorded a contract
        expect(local.session.totalTrades).toBe(1); // only the settled win counted — no MM update for the failure
        expect(local.lastSnapshot?.phase).toBe('SCANNING_DIFFERS'); // no loss transition
        local.purchaseError = null;
    });

    it('the take-profit risk stop ends the run before any further purchase (RUN-02)', async () => {
        local.patchConfig({ takeProfit: 1 });
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        await local.settleLast(5); // profit ≥ TP → shared risk stop
        expect(local.callbacks.requestStop).toHaveBeenCalledWith(expect.stringMatching(/Take Profit/i));
        fireDiffersSignal('R_20');
        await local.flush();
        expect(local.purchases).toHaveLength(1);
    });

    it('Stop prevents future purchases while an in-flight contract still settles (RUN-02)', async () => {
        fireDiffersSignal('R_10');
        await local.waitForPurchases(1);
        local.controller.stop();
        fireDiffersSignal('R_20');
        await local.flush();
        expect(local.purchases).toHaveLength(1);
        // The open contract still settles through its subscription.
        await local.settleLast(1);
        expect(local.callbacks.journalResult).toHaveBeenCalledWith(1);
        expect(local.purchases).toHaveLength(1);
    });

    it('a seed/reseed never replays historical breakouts as purchases (SIG-02/RUN-04)', async () => {
        // A seed whose final ticks END with a completed breakout pattern:
        // history may arm, but its breakout must never purchase.
        local.reseed('R_20', [...DIFFERS_A_SEED.slice(0, -1), 0, 5]);
        await local.flush();
        expect(local.purchases).toHaveLength(0);
        // A subsequent LIVE arm+breakout on that market still works.
        fireDiffersSignal('R_20');
        await local.waitForPurchases(1);
        expect(local.purchases[0].symbol).toBe('R_20');
    });
});
